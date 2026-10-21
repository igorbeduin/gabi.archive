import { expect, test } from '@playwright/test';
import { mockCatalogApi } from './fixtures/catalog-mock';

/**
 * #62 — um case que falha no meio do save não pode deixar o db.json para trás:
 * o admin reindexa mesmo assim, diz qual case falhou e a board fica suja.
 */
test('falha num case: reindexa, mostra o case e deixa salvar de novo', async ({ page }) => {
  await mockCatalogApi(page);
  const ok = { status: 200, contentType: 'application/json', body: '{"success":true}' };
  const calls: string[] = [];
  let failLeticia = true;

  await page.route('**/api/db/reindex', async (route) => {
    calls.push('reindex');
    await route.fulfill(ok);
  });
  await page.route('**/api/showcase/*', async (route) => {
    const slug = decodeURIComponent(new URL(route.request().url()).pathname.split('/').pop() ?? '');
    calls.push(`${route.request().method()} ${slug}`);
    if (failLeticia && slug === 'leticia-piercer' && route.request().method() === 'PUT') {
      await route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: '{"error":"R2 fora"}',
      });
      return;
    }
    await route.fulfill(ok);
  });
  await page.route('**/api/catalogs/*', async (route) => {
    if (route.request().method() === 'PUT') {
      calls.push('PUT catalog');
      await route.fulfill(ok);
      return;
    }
    await route.fallback();
  });

  await page.goto('/admin/branding');
  await page
    .locator('.board__card', { hasText: 'Langart' })
    .locator('[data-action="select"]')
    .first()
    .click();
  await page.locator('[data-field="title"]').fill('Langart Studio');

  const saveBtn = page.locator('[data-action="save"]');
  await saveBtn.click();
  await expect(page.locator('[data-toast]')).toContainText('cases não gravados: leticia-piercer');
  // Os outros cases foram gravados e o índice acompanhou o manifesto novo.
  expect(calls).toContain('PUT langart');
  expect(calls).toContain('PUT catarine-camargo');
  expect(calls.at(-1)).toBe('reindex');
  await expect(saveBtn).toBeEnabled();

  failLeticia = false;
  calls.length = 0;
  await saveBtn.click();
  await expect(page.locator('[data-toast]')).toContainText('Salvo no R2');
  expect(calls).toContain('PUT leticia-piercer');
  await expect(saveBtn).toBeDisabled();
});
