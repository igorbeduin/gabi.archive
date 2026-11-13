import { expect, test } from '@playwright/test';
import { mockCatalogApi } from './fixtures/catalog-mock';

/**
 * #62 — um case que falha no meio do save não pode deixar o db.json para trás:
 * o admin reindexa mesmo assim, diz qual case falhou e o Salvar continua ligado.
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
    .locator('[data-list] tr[data-item]', { hasText: 'Langart' })
    .locator('[data-action="select"]')
    .first()
    .click();
  await page.locator('[data-field="title"]').fill('Langart Studio');
  await page.getByRole('button', { name: 'Concluir' }).click();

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

test('delete que falha fica na fila e só ele é tentado de novo', async ({ page }) => {
  await mockCatalogApi(page);
  const ok = { status: 200, contentType: 'application/json', body: '{"success":true}' };
  const deletes: string[] = [];
  let failLangart = true;

  await page.route('**/api/db/reindex', (route) => route.fulfill(ok));
  await page.route('**/api/showcase/*', async (route) => {
    const slug = decodeURIComponent(new URL(route.request().url()).pathname.split('/').pop() ?? '');
    if (route.request().method() === 'DELETE') {
      deletes.push(slug);
      if (failLangart && slug === 'langart') {
        await route.fulfill({ status: 500, contentType: 'application/json', body: '{}' });
        return;
      }
    }
    await route.fulfill(ok);
  });
  await page.route('**/api/catalogs/*', async (route) => {
    if (route.request().method() === 'PUT') {
      await route.fulfill(ok);
      return;
    }
    await route.fallback();
  });

  await page.goto('/admin/branding');
  // Apaga os dois projetos pelo modal (#412), um de cada vez.
  for (const title of ['Langart', 'Leticia']) {
    await page
      .locator('[data-list] tr[data-item]', { hasText: title })
      .locator('[data-action="select"]')
      .click();
    page.once('dialog', (dialog) => void dialog.accept());
    await page.locator('[data-project-dialog] [data-action="delete"]').click();
    await expect(page.locator('[data-project-dialog]')).not.toBeVisible();
  }

  const saveBtn = page.locator('[data-action="save"]');
  await saveBtn.click();
  await expect(page.locator('[data-toast]')).toContainText('cases não removidos: langart');
  expect(deletes.sort()).toEqual(['langart', 'leticia-piercer']);
  await expect(saveBtn).toBeEnabled();

  failLangart = false;
  deletes.length = 0;
  await saveBtn.click();
  await expect(page.locator('[data-toast]')).toContainText('Salvo no R2');
  expect(deletes).toEqual(['langart']);
});
