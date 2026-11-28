import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, type Page, test } from '@playwright/test';
import { mockCatalogApi } from './fixtures/catalog-mock';
import { getOnly } from './fixtures/read-route';

/**
 * #71 / ADR 013 — os campos EN são editados ao lado (#72, `admin-i18n-edit`).
 * Editar o PT de um campo bilíngue não pode apagar o inglês que está no banco.
 */
const DB_DIR = join(dirname(fileURLToPath(import.meta.url)), '../../../../packages/catalog/db');
const ok = { status: 200, contentType: 'application/json', body: '{"success":true}' };

function fixture(path: string) {
  return JSON.parse(readFileSync(join(DB_DIR, path), 'utf8'));
}

async function save(page: Page) {
  await page.locator('[data-action="save"]').click();
  await expect(page.locator('[data-toast]')).toContainText('Salvo no R2');
}

test('Acervo: editar o título em PT mantém o EN', async ({ page }) => {
  const archive = fixture('archive.manifest.json');
  const id = archive.order[0];
  archive.items[id].title = { pt: 'Camiseta cavalo', en: 'Horse t-shirt' };
  await mockCatalogApi(page, { archive });

  const saved: { items?: Record<string, { title: unknown }> } = {};
  await page.route('**/api/db/reindex', (route) => route.fulfill(ok));
  await page.route('**/api/catalogs/*', async (route) => {
    if (route.request().method() === 'PUT') {
      Object.assign(saved, route.request().postDataJSON());
      await route.fulfill(ok);
      return;
    }
    await route.fallback();
  });

  await page.goto('/admin');
  await page.locator(`[data-item="${id}"] [data-action="select"]`).click();
  await expect(page.locator('[data-field="title"]')).toHaveValue('Camiseta cavalo');

  await page.locator('[data-field="title"]').fill('Camiseta do cavalo');
  // O Acervo edita num modal (#379): fecha antes de salvar.
  await page.keyboard.press('Escape');
  await save(page);

  expect(saved.items?.[id].title).toEqual({ pt: 'Camiseta do cavalo', en: 'Horse t-shirt' });
});

test('Branding: editar o título em PT mantém o EN do case', async ({ page }) => {
  const langart = fixture('showcase/langart.json');
  langart.title = { pt: 'Langart', en: 'Langart (EN)' };
  await mockCatalogApi(page);
  await page.route(
    '**/catalogs/showcase/langart.json*',
    getOnly((route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(langart) })
    )
  );

  const cases: Record<string, { title: unknown }> = {};
  await page.route('**/api/db/reindex', (route) => route.fulfill(ok));
  await page.route('**/api/showcase/*', async (route) => {
    if (route.request().method() === 'PUT') {
      const slug = decodeURIComponent(
        new URL(route.request().url()).pathname.split('/').pop() ?? ''
      );
      cases[slug] = route.request().postDataJSON();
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
  await page
    .locator('[data-list] tr[data-item]', { hasText: 'Langart' })
    .locator('[data-action="select"]')
    .first()
    .click();
  await page.locator('[data-field="title"]').fill('Langart Studio');
  await page.getByRole('button', { name: 'Concluir' }).click();
  await save(page);

  expect(cases.langart.title).toEqual({ pt: 'Langart Studio', en: 'Langart (EN)' });
});
