import { expect, type Page, test } from '@playwright/test';
import { mockCatalogApi } from './fixtures/catalog-mock';
import { getOnly } from './fixtures/read-route';

/**
 * #403 — alvos de 44px (`$admin-target`, #378) nos botões que sobraram da base clara. Os botões de
 * ação dos cartões e do `.inspector__media` saíram com o redesenho do quadro (#379, tabela + modal);
 * o que restava era o "Tentar de novo" do aviso de erro do R2, que em Sobre e contato vinha sem o
 * `board__btn` e ficava com a altura do texto. Aqui ele é medido em todos os quadros, junto com os
 * botões do topo do modal da peça (↑ ↓ Apagar e o X), que substituíram os do inspetor.
 *
 * A regra do admin é a altura (`$admin-target`, "altura mínima de botões, campos e itens do menu").
 * Na largura, o piso é o do WCAG 2.2 AA (2.5.8, 24px): os ↑ ↓ em pílula medem 42px de largura
 * (19/11/2026), e o `min-width` que os levaria a 44px não cabe no orçamento de CSS do admin.
 */

const TARGET_HEIGHT = 44;
const MIN_WIDTH = 24;

async function expectTarget(page: Page, selector: string) {
  const buttons = page.locator(selector);
  await expect(buttons.first()).toBeVisible();
  for (const button of await buttons.all()) {
    const box = await button.boundingBox();
    const label = (await button.getAttribute('aria-label')) ?? (await button.textContent());
    expect(box?.height ?? 0, `${label}: altura`).toBeGreaterThanOrEqual(TARGET_HEIGHT);
    expect(box?.width ?? 0, `${label}: largura`).toBeGreaterThanOrEqual(MIN_WIDTH);
  }
}

/** O R2 fora do ar: o quadro mostra o aviso com "Tentar de novo". */
async function failCatalogs(page: Page) {
  await page.unroute('**/api/catalogs/*');
  await page.route('**/api/catalogs/*', (route) =>
    route.request().method() === 'GET'
      ? route.fulfill({
          status: 503,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'Binding R2 ausente neste ambiente.' }),
        })
      : route.continue()
  );
}

test.beforeEach(async ({ page }) => {
  await mockCatalogApi(page);
  await page.route(
    '**/api/metrics-link',
    getOnly((route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: '{"url":null}' })
    )
  );
});

for (const path of ['/admin', '/admin/colagens', '/admin/branding', '/admin/music']) {
  test(`${path}: "Tentar de novo" do erro do R2 tem 44px de altura`, async ({ page }) => {
    await failCatalogs(page);
    await page.goto(path);
    await expect(page.locator('.board__error')).toBeVisible();
    await expectTarget(page, '.board__error [data-action="retry"]');
  });
}

test('/admin/site: "Tentar de novo" do erro do R2 tem 44px de altura', async ({ page }) => {
  await page.route(
    '**/api/config/site',
    getOnly((route) =>
      route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'Binding R2 ausente neste ambiente.' }),
      })
    )
  );
  await page.goto('/admin/site');
  await expect(page.locator('.board__error')).toContainText('site.json');
  await expectTarget(page, '.board__error [data-action="retry"]');
});

test('modal da peça: ↑ ↓ Apagar e o X têm 44px de altura', async ({ page }) => {
  await page.goto('/admin');
  await page.locator('[data-list] tr[data-item]').first().locator('td').nth(3).click();
  const dialog = page.locator('[data-piece-dialog]');
  await expect(dialog).toBeVisible();
  await expectTarget(page, '[data-piece-dialog] .admin-dialog__order button');
  await expectTarget(page, '[data-piece-dialog] [data-dialog-close]');
});
