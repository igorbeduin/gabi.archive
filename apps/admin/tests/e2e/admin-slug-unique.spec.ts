import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, type Page, test } from '@playwright/test';
import { mockCatalogApi } from './fixtures/catalog-mock';

/**
 * #61 — Branding e Trabalhos gravam o case em `showcase/<slug>.json`; o admin
 * não deixa um slug existir nas duas listagens.
 */
const DB_DIR = join(dirname(fileURLToPath(import.meta.url)), '../../../../packages/catalog/db');
const TRABALHOS = JSON.parse(readFileSync(join(DB_DIR, 'trabalhos.manifest.json'), 'utf8'));

type Puts = {
  catalogs: string[];
  showcase: string[];
  showcaseDeletes: string[];
  /** A versão base que cada DELETE de case mandou (#590). */
  deleteBases: (string | undefined)[];
};

async function mockWrites(page: Page): Promise<Puts> {
  const puts: Puts = { catalogs: [], showcase: [], showcaseDeletes: [], deleteBases: [] };
  const ok = { status: 200, contentType: 'application/json', body: '{"success":true}' };
  await page.route('**/api/db/reindex', (route) => route.fulfill(ok));
  await page.route('**/api/showcase/*', async (route) => {
    const path = decodeURIComponent(new URL(route.request().url()).pathname);
    if (route.request().method() === 'PUT') {
      puts.showcase.push(path);
    }
    if (route.request().method() === 'DELETE') {
      puts.showcaseDeletes.push(path);
      puts.deleteBases.push(route.request().headers()['x-base-version']);
    }
    await route.fulfill(ok);
  });
  await page.route('**/api/catalogs/*', async (route) => {
    if (route.request().method() === 'PUT') {
      puts.catalogs.push(route.request().postData() ?? '');
      await route.fulfill(ok);
      return;
    }
    await route.fallback();
  });
  return puts;
}

function trabalhosWith(slug: string) {
  const listing = structuredClone(TRABALHOS);
  listing.order.push(slug);
  listing.items[slug] = {
    id: slug,
    slug,
    title: slug,
    category: 'trabalhos',
    hover: { key: `hover/${slug}.jpg` },
  };
  return listing;
}

async function serveTrabalhos(page: Page, status: number, body?: unknown) {
  await page.route('**/api/catalogs/trabalhos', (route) =>
    route.request().method() === 'GET'
      ? route.fulfill({
          status,
          contentType: 'application/json',
          body: JSON.stringify(body ?? { error: 'Catálogo não encontrado.' }),
        })
      : route.fallback()
  );
}

/** Fecha o modal do projeto (#412), se aberto, e clica no Salvar do cabeçalho. */
async function clickSave(page: Page) {
  const dialog = page.locator('[data-project-dialog]');
  if (await dialog.isVisible()) {
    await dialog.getByRole('button', { name: 'Concluir' }).click();
  }
  await page.locator('[data-action="save"]').click();
}

async function save(page: Page) {
  await clickSave(page);
  await expect(page.locator('[data-toast]')).toContainText('Salvo no R2');
}

async function openLangart(page: Page) {
  await page.goto('/admin/branding');
  await page
    .locator('[data-list] tr[data-item]', { hasText: 'Langart' })
    .locator('[data-action="select"]')
    .first()
    .click();
  await expect(page.locator('[data-field="slug"]')).toHaveValue('langart');
}

test.describe('Admin: slug único entre Branding e Trabalhos (#61)', () => {
  test('recusa renomear o slug para um usado em Trabalhos', async ({ page }) => {
    await mockCatalogApi(page);
    const puts = await mockWrites(page);
    await openLangart(page);

    const slug = page.locator('[data-field="slug"]');
    await slug.fill('a-leste');
    await expect(slug).toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('[data-toast]')).toContainText('"a-leste" já é usado em Trabalhos');

    // Ao sair do campo, ele volta ao slug válido; a recusa não suja a board,
    // então não há save que leve o case para a-leste.
    await slug.press('Tab');
    await expect(slug).toHaveValue('langart');
    await expect(slug).not.toHaveAttribute('aria-invalid');
    await expect(page.locator('[data-action="save"]')).toBeDisabled();
    expect(puts.catalogs).toEqual([]);
    expect(puts.showcase).toEqual([]);
  });

  test('aceita um slug livre depois de uma recusa', async ({ page }) => {
    await mockCatalogApi(page);
    const puts = await mockWrites(page);
    await openLangart(page);

    const slug = page.locator('[data-field="slug"]');
    await slug.fill('a-leste');
    await expect(slug).toHaveAttribute('aria-invalid', 'true');
    await slug.fill('langart-studio');
    await expect(slug).not.toHaveAttribute('aria-invalid');
    await save(page);
    expect(puts.showcase).toContain('/api/showcase/langart-studio');
  });

  test('remover um projeto não apaga o case que Trabalhos ainda usa', async ({ page }) => {
    // Conflito antigo no R2: Trabalhos também lista "langart".
    await mockCatalogApi(page, { trabalhos: trabalhosWith('langart') });
    const puts = await mockWrites(page);
    await page.goto('/admin/branding');
    const row = page.locator('[data-list] tr[data-item]', { hasText: 'Langart' }).first();
    await row.locator('[data-action="select"]').click();
    page.once('dialog', (dialog) => void dialog.accept());
    await page.locator('[data-project-dialog] [data-action="delete"]').click();

    await save(page);
    expect(puts.showcaseDeletes).not.toContain('/api/showcase/langart');
  });

  test('salva normalmente quando Trabalhos ainda não existe no R2 (404)', async ({ page }) => {
    await mockCatalogApi(page);
    const puts = await mockWrites(page);
    await serveTrabalhos(page, 404);
    await openLangart(page);
    await page.locator('[data-field="slug"]').fill('a-leste');
    await expect(page.locator('[data-field="slug"]')).not.toHaveAttribute('aria-invalid');

    await save(page);
    expect(puts.showcase).toContain('/api/showcase/a-leste');
  });

  test('o slug gerado pelo título pula os slugs de Trabalhos', async ({ page }) => {
    await mockCatalogApi(page);
    await page.goto('/admin/branding');
    await expect(page.locator('[data-list] tr[data-item]').first()).toBeVisible();

    await page.locator('[data-action="new"]').click();
    await page.locator('[data-field="title"]').fill('A Leste');
    await expect(page.locator('[data-field="slug"]')).toHaveValue('a-leste-2');
  });

  test('o save confere Trabalhos no R2 e recusa um slug que entrou lá depois', async ({ page }) => {
    await mockCatalogApi(page);
    const puts = await mockWrites(page);
    await openLangart(page);
    await page.locator('[data-field="slug"]').fill('estudio-novo');

    // Outra aba salvou Trabalhos com o mesmo slug depois que esta board abriu.
    await serveTrabalhos(page, 200, trabalhosWith('estudio-novo'));

    await clickSave(page);
    await expect(page.locator('[data-toast]')).toContainText(
      'Slug já usado em Trabalhos: estudio-novo'
    );
    expect(puts.catalogs).toEqual([]);
    expect(puts.showcase).toEqual([]);
    await expect(page.locator('[data-action="save"]')).toBeEnabled();
  });
});

test.describe('Admin: trocar o slug apaga o case do slug antigo (#462)', () => {
  test('o save grava o slug novo e apaga só o documento do antigo', async ({ page }) => {
    await mockCatalogApi(page);
    const puts = await mockWrites(page);
    await openLangart(page);

    // Digitado tecla a tecla: os slugs do meio da digitação não existem no R2.
    const slug = page.locator('[data-field="slug"]');
    await slug.fill('');
    await slug.pressSequentially('langart-studio');
    await save(page);

    expect(puts.showcase).toContain('/api/showcase/langart-studio');
    expect(puts.showcaseDeletes).toEqual(['/api/showcase/langart']);
    // O DELETE é condicional (#590): leva a versão do case que a aba carregou.
    expect(puts.deleteBases).toHaveLength(1);
    expect(puts.deleteBases[0]).toMatch(/^[0-9a-f]{16,}$/);
  });

  test('voltar ao slug antigo antes de salvar não apaga nada', async ({ page }) => {
    await mockCatalogApi(page);
    const puts = await mockWrites(page);
    await openLangart(page);

    const slug = page.locator('[data-field="slug"]');
    await slug.fill('langart-studio');
    await page.locator('[data-field="title"]').fill('Langart Studio');
    await slug.fill('langart');
    await save(page);

    expect(puts.showcase).toContain('/api/showcase/langart');
    expect(puts.showcaseDeletes).toEqual([]);
  });

  test('o antigo fica no bucket enquanto o case novo não foi gravado', async ({ page }) => {
    await mockCatalogApi(page);
    const puts = await mockWrites(page);
    let failNew = true;
    await page.route('**/api/showcase/langart-studio', async (route) => {
      if (failNew && route.request().method() === 'PUT') {
        await route.fulfill({ status: 500, contentType: 'application/json', body: '{}' });
        return;
      }
      await route.fallback();
    });
    await openLangart(page);
    await page.locator('[data-field="slug"]').fill('langart-studio');

    await clickSave(page);
    await expect(page.locator('[data-toast]')).toContainText('cases não gravados: langart-studio');
    // Segurado de propósito, não um DELETE que falhou (#590): o toast não diz "não removidos".
    await expect(page.locator('[data-toast]')).not.toContainText('cases não removidos');
    expect(puts.showcaseDeletes).toEqual([]);

    // Salvar de novo grava o novo e só então apaga o antigo.
    failNew = false;
    await page.locator('[data-action="save"]').click();
    await expect(page.locator('[data-toast]')).toContainText('Salvo no R2');
    expect(puts.showcase).toContain('/api/showcase/langart-studio');
    expect(puts.showcaseDeletes).toEqual(['/api/showcase/langart']);
  });
});

test.describe('Admin: a fila de deletes sobrevive ao recarregar (#590)', () => {
  test('DELETE do slug antigo falhou: depois de recarregar, o save seguinte o apaga', async ({
    page,
  }) => {
    await mockCatalogApi(page);
    const puts = await mockWrites(page);
    let failOld = true;
    await page.route('**/api/showcase/langart', async (route) => {
      if (failOld && route.request().method() === 'DELETE') {
        await route.fulfill({ status: 500, contentType: 'application/json', body: '{}' });
        return;
      }
      await route.fallback();
    });
    await openLangart(page);
    await page.locator('[data-field="slug"]').fill('langart-studio');
    await clickSave(page);
    await expect(page.locator('[data-toast]')).toContainText('cases não removidos: langart');

    // Depois do reload, o R2 serve a listagem que o save gravou (langart-studio).
    const saved = puts.catalogs.at(-1) ?? '';
    await page.route('**/api/catalogs/branding', (route) =>
      route.request().method() === 'GET'
        ? route.fulfill({ status: 200, contentType: 'application/json', body: saved })
        : route.fallback()
    );
    failOld = false;
    puts.showcaseDeletes.length = 0;
    await page.reload();
    await expect(page.locator('[data-list] tr[data-item]').first()).toBeVisible();
    await expect(page.locator('[data-action="save"]')).toBeEnabled();
    await page.locator('[data-action="save"]').click();
    await expect(page.locator('[data-toast]')).toContainText('Salvo no R2');
    expect(puts.showcaseDeletes).toEqual(['/api/showcase/langart']);
  });
});
