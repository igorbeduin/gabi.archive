import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, type Page, type Route, test } from '@playwright/test';
import { documentVersion, STALE_DOCUMENT_ERROR } from '../../src/lib/document-version';
import { getOnly } from './fixtures/read-route';

/**
 * #93 — uma aba aberta antes de outra salvar não pode regravar o documento
 * velho: a aba nova já apagou do R2 as mídias que saíram, e o site passaria a
 * apontar para objetos que não existem. O "R2" aqui é um mapa em memória que
 * confere a versão do save como a Function (`x-base-version`, `/api/db/check`).
 */

const DB_DIR = join(dirname(fileURLToPath(import.meta.url)), '../../../../packages/catalog/db');

function loadFixtures(): Map<string, unknown> {
  const docs = new Map<string, unknown>();
  for (const file of readdirSync(DB_DIR)) {
    if (file.endsWith('.manifest.json')) {
      docs.set(file, JSON.parse(readFileSync(join(DB_DIR, file), 'utf8')));
    }
  }
  for (const file of readdirSync(join(DB_DIR, 'showcase'))) {
    docs.set(`showcase/${file}`, JSON.parse(readFileSync(join(DB_DIR, 'showcase', file), 'utf8')));
  }
  docs.set('music.manifest.json', {
    version: 1,
    catalog: 'music',
    mode: 'loop',
    order: ['lullaby', 'kawaii'],
    items: {
      lullaby: { id: 'lullaby', key: 'music/lullaby-abc.mp3', title: 'Happy Lullaby', ext: 'mp3' },
      kawaii: { id: 'kawaii', key: 'music/kawaii-abc.mp3', title: 'Kawaii 8bit', ext: 'mp3' },
    },
  });
  return docs;
}

type R2 = {
  docs: Map<string, unknown>;
  /** Documentos gravados pelo save (PUT aceito). */
  written: string[];
  /** PUTs recusados (409). */
  refused: string[];
  /** Tudo que veio depois de um PUT: reindex, prune, delete. */
  sideEffects: string[];
};

async function versionOf(docs: Map<string, unknown>, path: string): Promise<string | null> {
  return docs.has(path) ? documentVersion(docs.get(path)) : null;
}

function json(route: Route, status: number, body: unknown) {
  return route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
}

async function mockR2(page: Page): Promise<R2> {
  const r2: R2 = { docs: loadFixtures(), written: [], refused: [], sideEffects: [] };

  const conditionalPut = async (route: Route, path: string) => {
    const header = route.request().headers()['x-base-version'];
    const base = header === 'none' ? null : header;
    // Como a Function: sem o header, grava direto.
    if (header !== undefined && base !== (await versionOf(r2.docs, path))) {
      r2.refused.push(path);
      await json(route, 409, { error: STALE_DOCUMENT_ERROR });
      return;
    }
    const body: unknown = route.request().postDataJSON();
    r2.docs.set(path, body);
    r2.written.push(path);
    await json(route, 200, { success: true, version: await documentVersion(body) });
  };

  const serve = async (route: Route, path: string) => {
    if (!r2.docs.has(path)) {
      await json(route, 404, { error: 'Catálogo não encontrado.' });
      return;
    }
    await json(route, 200, r2.docs.get(path));
  };

  await page.route(
    '**/catalogs/*.manifest.json',
    getOnly((route) => serve(route, new URL(route.request().url()).pathname.split('/').pop() ?? ''))
  );
  await page.route(
    '**/catalogs/showcase/*.json*',
    getOnly((route) =>
      serve(route, `showcase/${new URL(route.request().url()).pathname.split('/').pop()}`)
    )
  );
  await page.route('**/api/catalogs/*', async (route) => {
    const name = new URL(route.request().url()).pathname.split('/').pop();
    const path = `${name}.manifest.json`;
    if (route.request().method() === 'PUT') {
      await conditionalPut(route, path);
      return;
    }
    await serve(route, path);
  });
  await page.route('**/api/showcase/*', async (route) => {
    const slug = new URL(route.request().url()).pathname.split('/').pop();
    if (route.request().method() === 'PUT') {
      await conditionalPut(route, `showcase/${slug}.json`);
      return;
    }
    r2.sideEffects.push(`delete showcase/${slug}`);
    await json(route, 200, { success: true });
  });
  await page.route('**/api/db/check', async (route) => {
    const { documents } = route.request().postDataJSON() as {
      documents: Record<string, string | null>;
    };
    const stale: string[] = [];
    for (const [path, version] of Object.entries(documents)) {
      if ((await versionOf(r2.docs, path)) !== version) {
        stale.push(path);
      }
    }
    await json(route, 200, { stale });
  });
  await page.route('**/api/db/reindex', async (route) => {
    r2.sideEffects.push('reindex');
    await json(route, 200, { projects: 0 });
  });
  await page.route('**/api/media/prune', async (route) => {
    r2.sideEffects.push('prune');
    const { keys } = route.request().postDataJSON() as { keys: string[] };
    await json(route, 200, { deleted: keys, kept: [], failed: [] });
  });
  await page.route('**/api/media?**', async (route) => {
    r2.sideEffects.push('delete media');
    await json(route, 200, { success: true });
  });
  return r2;
}

/** A outra aba salvou: o documento no R2 não é mais o que esta carregou. */
function otherTabSaves(r2: R2, path: string) {
  const doc = structuredClone(r2.docs.get(path)) as { order?: string[]; title?: unknown };
  if (Array.isArray(doc.order)) {
    doc.order = doc.order.slice(1);
  } else {
    doc.title = 'Editado na outra aba';
  }
  r2.docs.set(path, doc);
}

async function removeFirstAndSave(page: Page) {
  await page.locator('[data-list] [data-action="select"]').first().click();
  page.once('dialog', (dialog) => void dialog.accept());
  await page.locator('[data-dialog-body] [data-action="delete"]').click();
  await page.locator('[data-action="save"]').click();
}

const BOARDS = [
  { name: 'Acervo', path: '/admin', doc: 'archive.manifest.json' },
  { name: 'Colagens', path: '/admin/colagens', doc: 'colagens.manifest.json' },
  { name: 'Música', path: '/admin/music', doc: 'music.manifest.json' },
  { name: 'Branding (manifesto)', path: '/admin/branding', doc: 'branding.manifest.json' },
  { name: 'Branding (case)', path: '/admin/branding', doc: 'showcase/catarine-camargo.json' },
  { name: 'Trabalhos (manifesto)', path: '/admin/trabalhos', doc: 'trabalhos.manifest.json' },
];

test.describe('Save from a stale tab (#93)', () => {
  for (const board of BOARDS) {
    test(`${board.name}: the R2 changed after the load → refused, nothing written`, async ({
      page,
    }) => {
      const r2 = await mockR2(page);
      await page.goto(board.path);
      await expect(page.locator('[data-list] [data-action="select"]').first()).toBeVisible();
      const before = structuredClone(r2.docs.get(board.doc));
      otherTabSaves(r2, board.doc);
      const newer = structuredClone(r2.docs.get(board.doc));
      expect(newer).not.toEqual(before);

      await removeFirstAndSave(page);

      await expect(page.locator('[data-toast]')).toContainText(STALE_DOCUMENT_ERROR);
      expect(r2.written).toEqual([]);
      expect(r2.sideEffects).toEqual([]);
      expect(r2.docs.get(board.doc)).toEqual(newer);
    });
  }

  test('Acervo: the same save goes through when the R2 did not change', async ({ page }) => {
    const r2 = await mockR2(page);
    await page.goto('/admin');
    await expect(page.locator('[data-list] [data-action="select"]').first()).toBeVisible();

    await removeFirstAndSave(page);
    await expect(page.locator('[data-toast]')).toContainText('Salvo no R2');
    expect(r2.written).toEqual(['archive.manifest.json']);
    expect(r2.refused).toEqual([]);

    // O save seguinte parte da versão que esta aba acabou de gravar.
    await removeFirstAndSave(page);
    await expect(page.locator('[data-toast]')).toContainText('Salvo no R2');
    expect(r2.written).toEqual(['archive.manifest.json', 'archive.manifest.json']);
  });

  test('Branding: a fresh save checks and writes the manifest and every case', async ({ page }) => {
    const r2 = await mockR2(page);
    await page.goto('/admin/branding');
    await expect(page.locator('[data-list] [data-action="select"]').first()).toBeVisible();

    await removeFirstAndSave(page);
    await expect(page.locator('[data-toast]')).toContainText('Salvo no R2');
    expect(r2.refused).toEqual([]);
    expect(r2.written[0]).toBe('branding.manifest.json');
    expect(r2.written).toContain('showcase/catarine-camargo.json');

    // O save seguinte parte das versões que esta aba gravou (manifesto e cases).
    const firstRound = r2.written.length;
    await page.locator('[data-toast]').evaluate((el) => {
      el.textContent = '';
    });
    await removeFirstAndSave(page);
    await expect(page.locator('[data-toast]')).toContainText('Salvo no R2');
    expect(r2.refused).toEqual([]);
    expect(r2.written.length).toBeGreaterThan(firstRound);
  });

  test('Branding: a case saved by another tab between the check and its PUT → reload message', async ({
    page,
  }) => {
    const r2 = await mockR2(page);
    // A outra aba grava o case logo depois da conferência, no meio do save.
    await page.route('**/api/catalogs/*', async (route) => {
      if (route.request().method() === 'PUT') {
        otherTabSaves(r2, 'showcase/catarine-camargo.json');
      }
      await route.fallback();
    });
    await page.goto('/admin/branding');
    await expect(page.locator('[data-list] [data-action="select"]').first()).toBeVisible();

    await removeFirstAndSave(page);
    await expect(page.locator('[data-toast]')).toContainText(STALE_DOCUMENT_ERROR);
    await expect(page.locator('[data-toast]')).not.toContainText('Salve de novo');
    expect(r2.refused).toEqual(['showcase/catarine-camargo.json']);
    expect(r2.sideEffects).not.toContain('prune');
  });

  test('Branding: the old case of a renamed slug changed in another tab → refused, nothing deleted (#462)', async ({
    page,
  }) => {
    const r2 = await mockR2(page);
    await page.goto('/admin/branding');
    await page
      .locator('[data-list] tr[data-item]', { hasText: 'Langart' })
      .locator('[data-action="select"]')
      .click();
    await page.locator('[data-field="slug"]').fill('langart-studio');
    await page.locator('[data-project-dialog]').getByRole('button', { name: 'Concluir' }).click();
    // A outra aba editou só o texto do case antigo: o manifesto não mudou.
    otherTabSaves(r2, 'showcase/langart.json');
    const newer = structuredClone(r2.docs.get('showcase/langart.json'));

    await page.locator('[data-action="save"]').click();
    await expect(page.locator('[data-toast]')).toContainText(STALE_DOCUMENT_ERROR);
    expect(r2.written).toEqual([]);
    expect(r2.sideEffects).toEqual([]);
    expect(r2.docs.get('showcase/langart.json')).toEqual(newer);
  });
});
