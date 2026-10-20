import { expect, type Page, test } from '@playwright/test';
import { mockCatalogApi } from './fixtures/catalog-mock';

/**
 * #42 — salvar uma board não apaga bytes do bucket. O site público é SSG e
 * continua apontando para as chaves antigas até o próximo build.
 */
async function mockWrites(page: Page): Promise<string[]> {
  const mediaDeletes: string[] = [];
  const ok = { status: 200, contentType: 'application/json', body: '{"success":true}' };

  await page.route('**/api/media**', async (route) => {
    if (route.request().method() === 'DELETE') {
      mediaDeletes.push(route.request().url());
    }
    await route.fulfill(ok);
  });
  await page.route('**/api/db/reindex', (route) => route.fulfill(ok));
  await page.route('**/api/showcase/*', (route) => route.fulfill(ok));
  // `mockCatalogApi` só responde GET; o PUT do save cai aqui.
  await page.route('**/api/catalogs/*', async (route) => {
    if (route.request().method() === 'PUT') {
      await route.fulfill(ok);
      return;
    }
    await route.fallback();
  });
  return mediaDeletes;
}

async function bulkDeleteTwoAndSave(page: Page, path: string): Promise<string[]> {
  await mockCatalogApi(page);
  const mediaDeletes = await mockWrites(page);
  await page.goto(path);
  await expect(page.locator('.board__card').first()).toBeVisible();

  const boxes = page.locator('[data-action="bulk-toggle"]');
  await boxes.nth(0).check();
  await boxes.nth(1).check();
  page.once('dialog', (dialog) => void dialog.accept());
  await page.locator('[data-action="bulk-delete"]').click();

  await page.locator('[data-action="save"]').click();
  await expect(page.locator('[data-toast]')).toContainText('Salvo no R2');
  return mediaDeletes;
}

test.describe('Admin save keeps live media', () => {
  test('Acervo: bulk delete + save sends no media DELETE', async ({ page }) => {
    expect(await bulkDeleteTwoAndSave(page, '/admin')).toEqual([]);
  });

  test('Branding: bulk delete + save sends no media DELETE', async ({ page }) => {
    expect(await bulkDeleteTwoAndSave(page, '/admin/branding')).toEqual([]);
  });
});
