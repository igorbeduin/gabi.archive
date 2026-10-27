import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, type Page, test } from '@playwright/test';
import { mockCatalogApi } from './fixtures/catalog-mock';

/**
 * #72 / ADR 013 — os campos traduzíveis têm PT e EN lado a lado. EN vazio é
 * permitido, aparece como "usa o PT" e não grava nada.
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

test('Acervo: edita e salva o título e o alt em EN', async ({ page }) => {
  const archive = fixture('archive.manifest.json');
  const id = archive.order[0];
  const other = archive.order[1];
  archive.items[id].title = 'Camiseta cavalo';
  archive.items[id].alt = 'Camiseta com cavalo';
  archive.items[other].title = { pt: 'Cartaz', en: 'Poster' };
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
  const titleEn = page.locator('[data-field="title-en"]');
  const altEn = page.locator('[data-field="alt-en"]');
  // Sem tradução: o campo EN fica vazio e avisa que o site usa o PT.
  await expect(page.locator('[data-field="title"]')).toHaveValue('Camiseta cavalo');
  await expect(titleEn).toHaveValue('');
  await expect(titleEn).toHaveAttribute('placeholder', 'usa o PT');
  await expect(altEn).toHaveValue('');
  await expect(altEn).toHaveAttribute('placeholder', 'usa o PT');

  await titleEn.fill('Horse t-shirt');
  await altEn.fill('T-shirt with a horse');

  // Apagar o EN de outra peça volta a usar o PT.
  await page.locator(`[data-item="${other}"] [data-action="select"]`).click();
  await expect(titleEn).toHaveValue('Poster');
  await titleEn.fill('');
  await save(page);

  expect(saved.items?.[id].title).toEqual({ pt: 'Camiseta cavalo', en: 'Horse t-shirt' });
  expect(saved.items?.[id].alt).toEqual({ pt: 'Camiseta com cavalo', en: 'T-shirt with a horse' });
  expect(saved.items?.[other].title).toEqual({ pt: 'Cartaz' });

  await page.locator(`[data-item="${id}"] [data-action="select"]`).click();
  await expect(titleEn).toHaveValue('Horse t-shirt');
});

test('Branding: edita e salva o título do case e o alt da mídia em EN', async ({ page }) => {
  const langart = fixture('showcase/langart.json');
  await mockCatalogApi(page);
  await page.route('**/catalogs/showcase/langart.json*', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(langart) })
  );

  const cases: Record<string, { title: unknown; media: { alt: unknown }[] }> = {};
  const listings: Record<string, { items: Record<string, { title: unknown }> }> = {};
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
      const name = new URL(route.request().url()).pathname.split('/').pop() ?? '';
      listings[name] = route.request().postDataJSON();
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
  const titleEn = page.locator('[data-field="title-en"]');
  const mediaAltEn = page.locator('[data-field="media-alt-en"]').first();
  await expect(page.locator('[data-field="media-alt"]').first()).toHaveValue(
    'Identidade Langart — variações de cor'
  );
  await expect(titleEn).toHaveValue('');
  await expect(titleEn).toHaveAttribute('placeholder', 'usa o PT');
  await expect(mediaAltEn).toHaveValue('');
  await expect(mediaAltEn).toHaveAttribute('placeholder', 'usa o PT');

  await titleEn.fill('Langart (EN)');
  await mediaAltEn.fill('Langart identity — colour variations');
  await save(page);

  expect(cases.langart.title).toEqual({ pt: 'Langart', en: 'Langart (EN)' });
  expect(cases.langart.media[0].alt).toEqual({
    pt: 'Identidade Langart — variações de cor',
    en: 'Langart identity — colour variations',
  });
  // O título da listagem não traduz (ADR 013).
  expect(listings.branding.items.langart.title).toBe('Langart');
});
