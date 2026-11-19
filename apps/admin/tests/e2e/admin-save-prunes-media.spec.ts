import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, type Page, test } from '@playwright/test';
import { mockCatalogApi } from './fixtures/catalog-mock';
import { UPLOAD_DONE_TIMEOUT } from './fixtures/upload';

/**
 * #60 — o admin é o dono do ciclo de vida das mídias: depois do save, o que
 * saiu do documento sai do bucket (POST /api/media/prune). Reverte o #42, que
 * guardava os bytes enquanto o site era SSG.
 */
type Calls = {
  order: string[];
  prunes: string[][];
  mediaDeletes: string[];
  showcaseDeletes: string[];
};

/** 1×1 PNG, só para o `readImageSize` do upload resolver. */
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64'
);

async function mockWrites(page: Page, pruneStatus: () => number = () => 200): Promise<Calls> {
  const calls: Calls = { order: [], prunes: [], mediaDeletes: [], showcaseDeletes: [] };
  const ok = { status: 200, contentType: 'application/json', body: '{"success":true}' };

  await page.route('**/api/media/prune', async (route) => {
    const keys = (route.request().postDataJSON() as { keys: string[] }).keys;
    calls.order.push('prune');
    calls.prunes.push(keys);
    const status = pruneStatus();
    await route.fulfill({
      status,
      contentType: 'application/json',
      body: JSON.stringify(
        status === 200 ? { deleted: keys, kept: [], failed: [] } : { error: 'R2 fora' }
      ),
    });
  });
  await page.route('**/api/media?**', async (route) => {
    if (route.request().method() === 'DELETE') {
      calls.mediaDeletes.push(route.request().url());
    }
    await route.fulfill(ok);
  });
  await page.route('**/api/media/upload', (route) => route.fulfill({ ...ok, body: '{"key":"x"}' }));
  await page.route('**/api/db/reindex', async (route) => {
    calls.order.push('reindex');
    await route.fulfill(ok);
  });
  await page.route('**/api/showcase/*', async (route) => {
    if (route.request().method() === 'DELETE') {
      calls.showcaseDeletes.push(decodeURIComponent(new URL(route.request().url()).pathname));
    }
    await route.fulfill(ok);
  });
  // `mockCatalogApi` só responde GET; o PUT do save cai aqui.
  await page.route('**/api/catalogs/*', async (route) => {
    if (route.request().method() === 'PUT') {
      calls.order.push('put catalog');
      await route.fulfill(ok);
      return;
    }
    await route.fallback();
  });
  return calls;
}

async function openBoard(page: Page, path: string, pruneStatus?: () => number): Promise<Calls> {
  await mockCatalogApi(page);
  const calls = await mockWrites(page, pruneStatus);
  await page.goto(path);
  await expect(page.locator('[data-list] [data-action="select"]').first()).toBeVisible();
  return calls;
}

async function save(page: Page, text = 'Salvo no R2. O site já mostra a versão nova.') {
  await page.locator('[data-action="save"]').click();
  await expect(page.locator('[data-toast]')).toContainText(text);
}

async function bulkDeleteTwo(page: Page) {
  const boxes = page.locator('[data-action="bulk-toggle"]');
  await boxes.nth(0).check();
  await boxes.nth(1).check();
  page.once('dialog', (dialog) => void dialog.accept());
  await page.locator('[data-action="bulk-delete"]').click();
}

/** Branding e Trabalhos (#412) não têm seleção em lote: apaga os dois primeiros pelo modal. */
async function deleteTwoProjects(page: Page) {
  for (let i = 0; i < 2; i += 1) {
    await page.locator('[data-list] [data-action="select"]').first().click();
    page.once('dialog', (dialog) => void dialog.accept());
    await page.locator('[data-project-dialog] [data-action="delete"]').click();
    await expect(page.locator('[data-project-dialog]')).not.toBeVisible();
  }
}

test.describe('Admin save prunes removed media (#60)', () => {
  test('Acervo: bulk delete + save prunes the two items, after the catalog', async ({ page }) => {
    const calls = await openBoard(page, '/admin');
    await bulkDeleteTwo(page);
    await save(page);

    expect(calls.prunes).toHaveLength(1);
    const keys = calls.prunes[0] ?? [];
    expect(keys).toContain('archive/projetopessoal-camisetacavalo.png');
    expect(keys).toContain('archive/aleste-cartazexposicao.jpg');
    // A terceira peça continua na lista: os bytes dela ficam.
    expect(keys.some((key) => key.startsWith('archive/aleste-cartazexposicao2-2026'))).toBe(false);
    expect(calls.order).toEqual(['put catalog', 'reindex', 'prune']);
    expect(calls.mediaDeletes).toEqual([]);
  });

  test('Acervo: replacing a file + save prunes the old file, not the new one', async ({ page }) => {
    const calls = await openBoard(page, '/admin');
    await page.locator('[data-list] [data-action="select"]').first().click();
    await page
      .locator('[data-field="file"]')
      .setInputFiles({ name: 'troca.png', mimeType: 'image/png', buffer: TINY_PNG });
    await expect(page.locator('[data-toast]')).toContainText('Arquivo enviado', {
      timeout: UPLOAD_DONE_TIMEOUT,
    });
    // O Acervo edita num modal (#379): fecha antes de salvar.
    await page.getByRole('button', { name: 'Concluir' }).click();
    await save(page);

    const keys = calls.prunes[0] ?? [];
    expect(keys).toContain('archive/projetopessoal-camisetacavalo.png');
    // O arquivo novo (fallback e .webp que o admin gerou) fica; só o .avif
    // possível, que não existe, entra na lista.
    const fresh = keys.filter((key) => !key.startsWith('archive/projetopessoal-camisetacavalo.'));
    expect(fresh.every((key) => key.endsWith('.avif'))).toBe(true);
  });

  test('Branding: deleting two projects + save drops the cases and prunes their hover', async ({
    page,
  }) => {
    const calls = await openBoard(page, '/admin/branding');
    await deleteTwoProjects(page);
    await save(page);

    expect(calls.showcaseDeletes.sort()).toEqual([
      '/api/showcase/langart',
      '/api/showcase/leticia-piercer',
    ]);
    const keys = calls.prunes[0] ?? [];
    expect(keys).toContain('hover/langart.jpg');
    expect(keys).toContain('hover/leticia-piercer.jpg');
    expect(keys).not.toContain('hover/catarine-camargo.jpg');
  });

  test('a failed prune keeps the save, says what stayed and retries on the next save', async ({
    page,
  }) => {
    let status = 500;
    const calls = await openBoard(page, '/admin', () => status);
    await bulkDeleteTwo(page);
    await save(page, 'não saíram do bucket');
    const saveBtn = page.locator('[data-action="save"]');
    await expect(saveBtn).toBeEnabled();

    status = 200;
    await save(page);
    expect(calls.prunes).toHaveLength(2);
    expect(calls.prunes[1]).toEqual(calls.prunes[0]);
    await expect(saveBtn).toBeDisabled();
  });

  test('Colagens: replacing a piece + save prunes the old file', async ({ page }) => {
    const calls = await openBoard(page, '/admin/colagens');
    await page.locator('[data-list] [data-action="select"]').first().click();
    await page
      .locator('[data-field="file"]')
      .setInputFiles({ name: 'troca.png', mimeType: 'image/png', buffer: TINY_PNG });
    await expect(page.locator('[data-toast]')).toContainText('Arquivo enviado', {
      timeout: UPLOAD_DONE_TIMEOUT,
    });
    // As Colagens editam num modal (#411): fecha antes de salvar.
    await page.getByRole('button', { name: 'Concluir' }).click();
    await save(page);
    expect(calls.prunes[0]).toContain('colagens/colagem-02.png');
  });

  test('Branding: removing an attachment from a case + save prunes it', async ({ page }) => {
    const langart = readFileSync(
      join(
        dirname(fileURLToPath(import.meta.url)),
        '../../../../packages/catalog/db/showcase/langart.json'
      ),
      'utf8'
    );
    await page.route('**/catalogs/showcase/langart.json*', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: langart })
    );
    const calls = await openBoard(page, '/admin/branding');
    await page
      .locator('[data-list] tr[data-item]', { hasText: 'Langart' })
      .locator('[data-action="select"]')
      .first()
      .click();
    await page.locator('[data-action="remove-media"]').first().click();
    await page.getByRole('button', { name: 'Concluir' }).click();
    await save(page);
    expect(calls.prunes[0]).toContain('showcase/langart.png');
  });

  /** O primeiro reindex responde 500; os seguintes, 200 (a ordem das chamadas vai para `calls`). */
  async function failFirstReindex(page: Page, calls: Calls) {
    let reindexes = 0;
    await page.route('**/api/db/reindex', async (route) => {
      calls.order.push('reindex');
      reindexes += 1;
      await route.fulfill(
        reindexes === 1
          ? {
              status: 500,
              contentType: 'application/json',
              body: JSON.stringify({ error: 'catálogo inválido' }),
            }
          : { status: 200, contentType: 'application/json', body: '{"success":true}' }
      );
    });
  }

  /** Reindex falhou depois do PUT: o Salvar fica ligado e o segundo clique reindexa e poda (#411). */
  async function expectRetryAfterFailedReindex(page: Page, calls: Calls) {
    const saveBtn = page.locator('[data-action="save"]');
    await saveBtn.click();
    await expect(page.locator('[data-toast]')).toContainText('não foi atualizado');
    await expect(saveBtn).toBeEnabled();
    expect(calls.prunes).toHaveLength(0);

    await save(page);
    expect(calls.order).toEqual(['put catalog', 'reindex', 'put catalog', 'reindex', 'prune']);
    expect(calls.prunes).toHaveLength(1);
    await expect(saveBtn).toBeDisabled();
  }

  test('Colagens: a failed reindex keeps Save on, and the next save reindexes and prunes', async ({
    page,
  }) => {
    const calls = await openBoard(page, '/admin/colagens');
    await failFirstReindex(page, calls);
    await page.locator('[data-list] [data-action="select"]').first().click();
    await page
      .locator('[data-field="file"]')
      .setInputFiles({ name: 'troca.png', mimeType: 'image/png', buffer: TINY_PNG });
    await expect(page.locator('[data-toast]')).toContainText('Arquivo enviado', {
      timeout: UPLOAD_DONE_TIMEOUT,
    });
    await page.getByRole('button', { name: 'Concluir' }).click();

    await expectRetryAfterFailedReindex(page, calls);
    expect(calls.prunes[0]).toContain('colagens/colagem-02.png');
  });

  test('Acervo: a failed reindex keeps Save on, and the next save reindexes and prunes', async ({
    page,
  }) => {
    const calls = await openBoard(page, '/admin');
    await failFirstReindex(page, calls);
    await bulkDeleteTwo(page);

    await expectRetryAfterFailedReindex(page, calls);
    expect(calls.prunes[0]).toContain('archive/projetopessoal-camisetacavalo.png');
  });
});
