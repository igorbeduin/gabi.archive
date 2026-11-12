import { expect, type Page, test } from '@playwright/test';
import { mockCatalogApi } from './fixtures/catalog-mock';

async function totalCount(page: Page): Promise<number> {
  return Number.parseInt((await page.locator('[data-total-count]').textContent()) || '0', 10);
}

async function expectNamedCheckboxes(page: Page) {
  const cards = page.locator('.board__card');
  const named = page.getByRole('checkbox', { name: /^Selecionar / });
  await expect(cards.first()).toBeVisible();
  await expect(named).toHaveCount(await cards.count());
}

async function markFirstCards(page: Page, count: number) {
  const boxes = page.locator('[data-action="bulk-toggle"]');
  for (let i = 0; i < count; i += 1) {
    await boxes.nth(i).check();
  }
}

async function deleteMarkedCards(page: Page) {
  const deletedUrls: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'DELETE') {
      deletedUrls.push(request.url());
    }
  });

  page.once('dialog', (dialog) => {
    const message = dialog.message();
    const type = dialog.type();
    void dialog.accept();
    expect(type).toBe('confirm');
    expect(message).toMatch(/Apagar 2 itens/);
  });

  await page.locator('[data-action="bulk-delete"]').click();
  return deletedUrls;
}

async function bulkDeleteTwoVisibleCards(page: Page, path: string) {
  await mockCatalogApi(page);
  await page.goto(path);

  await expectNamedCheckboxes(page);
  const before = await totalCount(page);
  expect(before).toBeGreaterThanOrEqual(2);

  const bulkDelete = page.locator('[data-action="bulk-delete"]');
  await expect(bulkDelete).toBeDisabled();
  await expect(bulkDelete).toHaveText('Apagar 0 itens');

  await markFirstCards(page, 2);
  await expect(page.locator('.board__card.is-bulk-selected')).toHaveCount(2);
  await expect(bulkDelete).toBeEnabled();
  await expect(bulkDelete).toHaveText('Apagar 2 itens');

  const saveBtn = page.locator('[data-action="save"]');
  await expect(saveBtn).toBeDisabled();

  const deletedUrls = await deleteMarkedCards(page);

  await expect(page.locator('[data-total-count]')).toHaveText(String(before - 2));
  await expect(page.locator('.board__card')).toHaveCount(before - 2);
  await expect(saveBtn).toBeEnabled();
  await expect(bulkDelete).toBeDisabled();
  await expect(bulkDelete).toHaveText('Apagar 0 itens');
  expect(deletedUrls).toEqual([]);
}

test.describe('Admin bulk delete', () => {
  test('Branding: shared path marks two cards and drops the count by two', async ({ page }) => {
    await bulkDeleteTwoVisibleCards(page, '/admin/branding');
  });
});

/**
 * #379 — no Acervo a seleção em lote só aparece com algo marcado: a barra "N selecionadas ·
 * Desmarcar · Apagar N peças" surge acima da Tabela.
 */
test.describe('Acervo: seleção em lote', () => {
  const rows = (page: Page) => page.locator('[data-list] tr[data-item]');
  const bar = (page: Page) => page.locator('[data-bulk-bar]');

  test.beforeEach(async ({ page }) => {
    await mockCatalogApi(page);
    await page.goto('/admin');
    await expect(rows(page).first()).toBeVisible();
  });

  test('marca duas, apaga localmente e o Salvar continua exigido', async ({ page }) => {
    await expect(page.getByRole('checkbox', { name: /^Selecionar / })).toHaveCount(
      await rows(page).count()
    );
    const before = await totalCount(page);
    await expect(bar(page)).toBeHidden();
    await expect(
      page.getByRole('button', { name: /^Selecionar visíveis|^Limpar seleção/ })
    ).toHaveCount(0);

    await markFirstCards(page, 2);
    await expect(bar(page)).toBeVisible();
    await expect(bar(page)).toContainText('2 selecionadas');
    const bulkDelete = bar(page).locator('[data-action="bulk-delete"]');
    await expect(bulkDelete).toHaveText('Apagar 2 peças');
    await expect(page.locator('[data-list] tr.is-bulk-selected')).toHaveCount(2);
    await expect(page.locator('[data-action="save"]')).toBeDisabled();

    const deletedUrls: string[] = [];
    page.on('request', (request) => {
      if (request.method() === 'DELETE') {
        deletedUrls.push(request.url());
      }
    });
    page.once('dialog', (dialog) => {
      expect(dialog.message()).toMatch(/^Apagar 2 peças\?/);
      void dialog.accept();
    });
    await bulkDelete.click();

    await expect(page.locator('[data-total-count]')).toHaveText(String(before - 2));
    await expect(rows(page)).toHaveCount(before - 2);
    await expect(bar(page)).toBeHidden();
    await expect(page.locator('[data-action="save"]')).toHaveText('Salvar 2 alterações');
    await expect(page.locator('[data-action="save"]')).toBeEnabled();
    expect(deletedUrls).toEqual([]);
  });

  test('Desmarcar esconde a barra e limpa as caixas', async ({ page }) => {
    await markFirstCards(page, 1);
    await expect(bar(page)).toContainText('1 selecionada');
    await expect(bar(page).locator('[data-action="bulk-delete"]')).toHaveText('Apagar 1 peça');

    await bar(page).getByRole('button', { name: 'Desmarcar' }).click();
    await expect(bar(page)).toBeHidden();
    await expect(page.locator('[data-list] tr.is-bulk-selected')).toHaveCount(0);
    await expect(page.locator('[data-action="bulk-toggle"]:checked')).toHaveCount(0);
  });

  test('a caixa não abre o modal da peça', async ({ page }) => {
    await page.locator('[data-action="bulk-toggle"]').first().check();
    await expect(page.locator('[data-piece-dialog]')).not.toBeVisible();
    await expect(rows(page).first()).toHaveClass(/is-bulk-selected/);

    await rows(page).first().locator('[data-action="select"]').click();
    await expect(page.locator('[data-piece-dialog] [data-inspector-form]')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-action="bulk-toggle"]').first()).toBeChecked();
  });

  test('cancelar a confirmação não mexe no catálogo', async ({ page }) => {
    const before = await totalCount(page);
    await markFirstCards(page, 2);
    page.once('dialog', (dialog) => void dialog.dismiss());
    await page.locator('[data-action="bulk-delete"]').click();

    await expect(page.locator('[data-total-count]')).toHaveText(String(before));
    await expect(page.locator('[data-action="save"]')).toBeDisabled();
    await expect(bar(page)).toBeVisible();
    await expect(page.locator('[data-list] tr.is-bulk-selected')).toHaveCount(2);
  });
});
