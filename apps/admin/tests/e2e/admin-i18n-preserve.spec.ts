import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, type Page, test } from '@playwright/test';
import { mockCatalogApi } from './fixtures/catalog-mock';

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

test('Acervo: editar título e alt em PT mantém o EN', async ({ page }) => {
  const archive = fixture('archive.manifest.json');
  const id = archive.order[0];
  archive.items[id].title = { pt: 'Camiseta cavalo', en: 'Horse t-shirt' };
  archive.items[id].alt = { pt: 'Camiseta com cavalo', en: 'T-shirt with a horse' };
  await mockCatalogApi(page, { archive });

  const saved: { items?: Record<string, { title: unknown; alt: unknown }> } = {};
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
  await expect(page.locator('[data-field="alt"]')).toHaveValue('Camiseta com cavalo');

  await page.locator('[data-field="title"]').fill('Camiseta do cavalo');
  await page.locator('[data-field="alt"]').fill('Camiseta branca com cavalo');
  await save(page);

  expect(saved.items?.[id].title).toEqual({ pt: 'Camiseta do cavalo', en: 'Horse t-shirt' });
  expect(saved.items?.[id].alt).toEqual({
    pt: 'Camiseta branca com cavalo',
    en: 'T-shirt with a horse',
  });
});

test('Branding: editar título e alt da mídia em PT mantém o EN do case', async ({ page }) => {
  const langart = fixture('showcase/langart.json');
  langart.title = { pt: 'Langart', en: 'Langart (EN)' };
  langart.media[0].alt = { pt: 'Identidade Langart', en: 'Langart identity' };
  await mockCatalogApi(page);
  await page.route('**/catalogs/showcase/langart.json*', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(langart) })
  );

  const cases: Record<string, { title: unknown; media: { alt: unknown }[] }> = {};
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
    .locator('.board__card', { hasText: 'Langart' })
    .locator('[data-action="select"]')
    .first()
    .click();
  const mediaAlt = page.locator('[data-field="media-alt"]').first();
  await expect(mediaAlt).toHaveValue('Identidade Langart');

  await mediaAlt.fill('Identidade Langart — cores');
  await page.locator('[data-field="title"]').fill('Langart Studio');
  await save(page);

  expect(cases.langart.title).toEqual({ pt: 'Langart Studio', en: 'Langart (EN)' });
  expect(cases.langart.media[0].alt).toEqual({
    pt: 'Identidade Langart — cores',
    en: 'Langart identity',
  });
});
