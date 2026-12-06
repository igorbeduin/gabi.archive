import { expect, type Page, test } from '@playwright/test';
import { mockCatalogApi } from './fixtures/catalog-mock';
import { fulfillTinyImage } from './fixtures/read-route';

/**
 * #720 — campo "Cor da fonte no hover" de cada projeto no modal de Branding e Trabalhos: a cor
 * salva aparece no seletor, no hex e na amostra; o seletor e o hex andam juntos; vazio é "sem cor";
 * um hex inválido não entra (o campo volta à última cor válida e avisa); o Salvar grava o
 * `textColor` do item na listagem.
 */

const ok = { status: 200, contentType: 'application/json', body: '{"success":true}' };
type Listing = { items: Record<string, { textColor?: unknown }> };

const dialog = (page: Page) => page.locator('[data-project-dialog]');
const hexField = (page: Page) => dialog(page).locator('[data-field="text-color"]');
const picker = (page: Page) => dialog(page).locator('[data-field="text-color-picker"]');
const sample = (page: Page) => dialog(page).locator('[data-text-sample]');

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

test('Branding: lê, troca, apaga e cria a cor da fonte e salva no manifesto (#720)', async ({
  page,
}) => {
  const listings = await captureListings(page);
  await page.goto('/admin/branding');

  // Case com cor no fixture: os dois campos e a amostra (o título na cor, sobre o hover).
  await open(page, 'Catarine Camargo');
  await expect(hexField(page)).toHaveValue('#ffd166');
  await expect(picker(page)).toHaveValue('#ffd166');
  await expect(dialog(page).getByLabel('Cor da fonte no hover (hex)')).toBeVisible();
  await expect(sample(page)).toHaveText('Catarine Camargo');
  await expect(sample(page)).toHaveCSS('color', 'rgb(255, 209, 102)');
  // O seletor de cor muda o hex e a amostra.
  await picker(page).fill('#336699');
  await expect(hexField(page)).toHaveValue('#336699');
  await expect(sample(page)).toHaveCSS('color', 'rgb(51, 102, 153)');
  await close(page);

  // Case sem cor: hex vazio, amostra na letra escura com o contorno branco.
  await open(page, 'Langart');
  await expect(hexField(page)).toHaveValue('');
  await expect(hexField(page)).toHaveAttribute('placeholder', 'Sem cor');
  await expect(sample(page)).toHaveCSS('color', 'rgb(26, 26, 26)');
  await expect(sample(page)).toHaveCSS('-webkit-text-stroke-color', 'rgb(255, 255, 255)');
  // O hex sem `#` e em maiúsculas é aceito e muda o seletor.
  await hexField(page).fill('AE90BA');
  await expect(picker(page)).toHaveValue('#ae90ba');
  await expect(sample(page)).toHaveCSS('color', 'rgb(174, 144, 186)');
  await close(page);

  await open(page, 'Leticila Piercer');
  await hexField(page).fill('#123456');
  await hexField(page).fill('');
  await expect(sample(page)).toHaveCSS('color', 'rgb(26, 26, 26)');
  await close(page);

  await page.locator('[data-action="save"]').click();
  await expect(page.locator('[data-toast]')).toContainText('Salvo no R2');

  expect(listings.branding.items['catarine-camargo'].textColor).toBe('#336699');
  expect(listings.branding.items.langart.textColor).toBe('#ae90ba');
  expect(listings.branding.items['leticia-piercer']).not.toHaveProperty('textColor');
});

test('Trabalhos: hex inválido não entra; o campo volta à última cor válida (#720)', async ({
  page,
}) => {
  const listings = await captureListings(page);
  await page.goto('/admin/trabalhos');

  await open(page, 'Djs Gostosas');
  await expect(hexField(page)).toHaveValue('#9ad1d4');
  // O `maxlength="7"` já corta o que passa de 7 caracteres; aqui, o que cabe e não é hex.
  for (const typed of ['#fff', 'red', '#9ad1z4']) {
    await hexField(page).fill(typed);
    await expect(hexField(page)).toHaveAttribute('aria-invalid', 'true');
    await hexField(page).blur();
    await expect(hexField(page)).toHaveValue('#9ad1d4');
    await expect(hexField(page)).not.toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('[data-toast]')).toContainText('Cor inválida');
  }
  // Nada mudou: o Salvar continua desligado.
  await expect(page.locator('[data-action="save"]')).toBeDisabled();

  await hexField(page).fill('#0a0a0a');
  await close(page);
  await page.locator('[data-action="save"]').click();
  await expect(page.locator('[data-toast]')).toContainText('Salvo no R2');
  expect(listings.trabalhos.items['djs-gostosas'].textColor).toBe('#0a0a0a');
  expect(listings.trabalhos.items['a-leste']).not.toHaveProperty('textColor');
});
