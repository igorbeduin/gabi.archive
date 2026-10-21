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

type Puts = { catalogs: string[]; showcase: string[] };

async function mockWrites(page: Page): Promise<Puts> {
  const puts: Puts = { catalogs: [], showcase: [] };
  const ok = { status: 200, contentType: 'application/json', body: '{"success":true}' };
  await page.route('**/api/db/reindex', (route) => route.fulfill(ok));
  await page.route('**/api/showcase/*', async (route) => {
    if (route.request().method() === 'PUT') {
      puts.showcase.push(decodeURIComponent(new URL(route.request().url()).pathname));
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

async function openLangart(page: Page) {
  await page.goto('/admin/branding');
  await page
    .locator('.board__card', { hasText: 'Langart' })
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

    // O case continua no slug válido: o save não toca showcase/a-leste.json.
    await slug.fill('langart-studio');
    await expect(slug).not.toHaveAttribute('aria-invalid');
    await page.locator('[data-action="save"]').click();
    await expect(page.locator('[data-toast]')).toContainText('Salvo no R2');
    expect(puts.showcase).toContain('/api/showcase/langart-studio');
    expect(puts.showcase).not.toContain('/api/showcase/a-leste');
  });

  test('o slug gerado pelo título pula os slugs de Trabalhos', async ({ page }) => {
    await mockCatalogApi(page);
    await page.goto('/admin/branding');
    await expect(page.locator('.board__card').first()).toBeVisible();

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
    const stale = structuredClone(TRABALHOS);
    stale.order.push('estudio-novo');
    stale.items['estudio-novo'] = {
      id: 'estudio-novo',
      slug: 'estudio-novo',
      title: 'Estúdio Novo',
      category: 'trabalhos',
      hover: { key: 'hover/estudio-novo.jpg' },
    };
    await page.route('**/api/catalogs/trabalhos', (route) =>
      route.request().method() === 'GET'
        ? route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify(stale),
          })
        : route.fallback()
    );

    await page.locator('[data-action="save"]').click();
    await expect(page.locator('[data-toast]')).toContainText(
      'Slug já usado em Trabalhos: estudio-novo'
    );
    expect(puts.catalogs).toEqual([]);
    expect(puts.showcase).toEqual([]);
    await expect(page.locator('[data-action="save"]')).toBeEnabled();
  });
});
