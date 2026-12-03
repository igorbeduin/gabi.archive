import { expect, type Page, test } from '@playwright/test';
import { mockCatalogApi } from './fixtures/catalog-mock';
import { fulfillTinyImage } from './fixtures/read-route';

/**
 * #721 — campo "Ano" de cada projeto no modal de Branding e Trabalhos: o ano salvo aparece no
 * campo, vazio é "sem ano", um ano fora da faixa não entra (o campo volta ao último válido e avisa)
 * e o Salvar grava o `year` do item na listagem.
 */

const ok = { status: 200, contentType: 'application/json', body: '{"success":true}' };
type Listing = { items: Record<string, { year?: unknown }> };

const dialog = (page: Page) => page.locator('[data-project-dialog]');
const yearField = (page: Page) => dialog(page).locator('[data-field="year"]');

async function open(page: Page, title: string) {
  await page
    .locator('[data-list] tr[data-item]', { hasText: title })
    .locator('[data-action="select"]')
    .click();
  await expect(dialog(page).locator('[data-dialog-title]')).toHaveText(title);
}

async function close(page: Page) {
  await page.getByRole('button', { name: 'Concluir' }).click();
  await expect(dialog(page)).toBeHidden();
}

async function captureListings(page: Page): Promise<Record<string, Listing>> {
  const listings: Record<string, Listing> = {};
  await page.route('**/api/db/reindex', (route) => route.fulfill(ok));
  await page.route('**/api/showcase/*', (route) => route.fulfill(ok));
  await page.route('**/api/catalogs/*', async (route) => {
    if (route.request().method() === 'PUT') {
      const name = new URL(route.request().url()).pathname.split('/').pop() ?? '';
      listings[name] = route.request().postDataJSON();
      await route.fulfill(ok);
      return;
    }
    await route.fallback();
  });
  return listings;
}

test.beforeEach(async ({ page }) => {
  await mockCatalogApi(page);
  await page.route(/\/hover\/[^/?#]+\.(avif|webp|jpg|png)(\?.*)?$/, fulfillTinyImage);
});

test('Branding: edita, apaga e cria o ano e salva no manifesto (#721)', async ({ page }) => {
  const listings = await captureListings(page);
  await page.goto('/admin/branding');

  await open(page, 'Langart');
  await expect(yearField(page)).toHaveValue('2025');
  await expect(dialog(page).getByLabel('Ano')).toBeVisible();
  await yearField(page).fill('2024');
  await close(page);

  await open(page, 'Catarine Camargo');
  await expect(yearField(page)).toHaveValue('');
  await expect(yearField(page)).toHaveAttribute('placeholder', 'Sem ano');
  await yearField(page).fill('2023');
  await close(page);

  await open(page, 'Leticila Piercer');
  await expect(yearField(page)).toHaveValue('2025');
  await yearField(page).fill('');
  await close(page);

  await expect(page.locator('[data-save-status]')).not.toHaveText('Sem alterações.');
  await page.locator('[data-action="save"]').click();
  await expect(page.locator('[data-toast]')).toContainText('Salvo no R2');

  expect(listings.branding.items.langart.year).toBe(2024);
  expect(listings.branding.items['catarine-camargo'].year).toBe(2023);
  expect(listings.branding.items['leticia-piercer']).not.toHaveProperty('year');
});

test('Trabalhos: ano fora da faixa não entra; o campo volta ao último válido (#721)', async ({
  page,
}) => {
  const listings = await captureListings(page);
  await page.goto('/admin/trabalhos');

  await open(page, 'A Leste');
  await expect(yearField(page)).toHaveValue('2026');
  for (const typed of ['1899', '20', 'abcd']) {
    await yearField(page).fill(typed);
    await expect(yearField(page)).toHaveAttribute('aria-invalid', 'true');
    await yearField(page).blur();
    await expect(yearField(page)).toHaveValue('2026');
    await expect(yearField(page)).not.toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('[data-toast]')).toContainText('Ano inválido');
  }
  // Nada mudou: o Salvar continua desligado.
  await expect(page.locator('[data-action="save"]')).toBeDisabled();

  await yearField(page).fill('2027');
  await close(page);
  await page.locator('[data-action="save"]').click();
  await expect(page.locator('[data-toast]')).toContainText('Salvo no R2');
  expect(listings.trabalhos.items['a-leste'].year).toBe(2027);
  expect(listings.trabalhos.items['fylhas-do-dragao'].year).toBe(2026);
});
