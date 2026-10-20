import { expect, type Page, test } from '@playwright/test';
import { mockCatalogApi } from './fixtures/catalog-mock';

/**
 * #42 — salvar uma board não apaga bytes do bucket. O site público é SSG e
 * continua apontando para as chaves antigas até o próximo build.
 */
interface Deletes {
  media: string[];
  showcase: string[];
}

/** 1×1 PNG, só para o `readImageSize` do upload resolver. */
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64'
);

async function mockWrites(page: Page): Promise<Deletes> {
  const deletes: Deletes = { media: [], showcase: [] };
  const ok = { status: 200, contentType: 'application/json', body: '{"success":true}' };

  await page.route('**/api/media**', async (route) => {
    if (route.request().method() === 'DELETE') {
      deletes.media.push(route.request().url());
    }
    await route.fulfill(ok);
  });
  await page.route('**/api/db/reindex', (route) => route.fulfill(ok));
  await page.route('**/api/showcase/*', async (route) => {
    if (route.request().method() === 'DELETE') {
      deletes.showcase.push(decodeURIComponent(new URL(route.request().url()).pathname));
    }
    await route.fulfill(ok);
  });
  // `mockCatalogApi` só responde GET; o PUT do save cai aqui.
  await page.route('**/api/catalogs/*', async (route) => {
    if (route.request().method() === 'PUT') {
      await route.fulfill(ok);
      return;
    }
    await route.fallback();
  });
  return deletes;
}

async function openBoard(page: Page, path: string): Promise<Deletes> {
  await mockCatalogApi(page);
  const deletes = await mockWrites(page);
  await page.goto(path);
  await expect(page.locator('.board__card').first()).toBeVisible();
  return deletes;
}

async function save(page: Page) {
  await page.locator('[data-action="save"]').click();
  await expect(page.locator('[data-toast]')).toContainText('Salvo no R2');
}

async function bulkDeleteTwo(page: Page) {
  const boxes = page.locator('[data-action="bulk-toggle"]');
  await boxes.nth(0).check();
  await boxes.nth(1).check();
  page.once('dialog', (dialog) => void dialog.accept());
  await page.locator('[data-action="bulk-delete"]').click();
}

test.describe('Admin save keeps live media', () => {
  test('Acervo: bulk delete + save sends no media DELETE', async ({ page }) => {
    const deletes = await openBoard(page, '/admin');
    await bulkDeleteTwo(page);
    await save(page);
    expect(deletes.media).toEqual([]);
  });

  test('Acervo: replacing a file + save sends no media DELETE', async ({ page }) => {
    const deletes = await openBoard(page, '/admin');
    await page.locator('.board__card [data-action="select"]').first().click();
    await page
      .locator('[data-field="file"]')
      .setInputFiles({ name: 'troca.png', mimeType: 'image/png', buffer: TINY_PNG });
    await expect(page.locator('[data-toast]')).toContainText('Arquivo enviado');
    await save(page);
    expect(deletes.media).toEqual([]);
  });

  test('Branding: bulk delete + save drops the cases, not the media', async ({ page }) => {
    const deletes = await openBoard(page, '/admin/branding');
    const slugs = await page
      .locator('.board__card-meta')
      .evaluateAll((nodes) => nodes.slice(0, 2).map((node) => node.textContent?.trim() || ''));
    await bulkDeleteTwo(page);
    await save(page);
    expect(deletes.media).toEqual([]);
    expect(deletes.showcase.sort()).toEqual(slugs.map((slug) => `/api/showcase/${slug}`).sort());
  });
});
