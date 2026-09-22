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
  test('Acervo: mark two cards, delete locally, keep Save required', async ({ page }) => {
    await bulkDeleteTwoVisibleCards(page, '/admin');
  });

  test('Branding: shared path marks two cards and drops the count by two', async ({ page }) => {
    await bulkDeleteTwoVisibleCards(page, '/admin/branding');
  });

  test('Acervo: bulk-delete stays disabled with an empty selection', async ({ page }) => {
    await mockCatalogApi(page);
    await page.goto('/admin');
    await expectNamedCheckboxes(page);

    const bulkDelete = page.locator('[data-action="bulk-delete"]');
    await expect(bulkDelete).toBeDisabled();

    await markFirstCards(page, 1);
    await expect(bulkDelete).toBeEnabled();
    await expect(bulkDelete).toHaveText('Apagar 1 item');

    await page.locator('[data-action="clear-selection"]').click();
    await expect(bulkDelete).toBeDisabled();
    await expect(page.locator('.board__card.is-bulk-selected')).toHaveCount(0);
    await expect(page.getByRole('checkbox', { name: /^Selecionar / })).toHaveCount(
      await page.locator('.board__card').count()
    );
    await expect(page.locator('[data-action="bulk-toggle"]:checked')).toHaveCount(0);
  });

  test('Acervo: select-visible respects the search filter', async ({ page }) => {
    await mockCatalogApi(page);
    await page.goto('/admin');
    await expect(page.locator('.board__card').first()).toBeVisible();

    const search = page.locator('[data-search-input]');
    await search.fill('Cavalo');

    const visibleCards = page.locator('.board__card');
    const visibleCount = await visibleCards.count();
    expect(visibleCount).toBeGreaterThan(0);
    expect(visibleCount).toBeLessThan(await totalCount(page));

    await page.locator('[data-action="select-visible"]').click();
    await expect(page.locator('[data-action="bulk-toggle"]:checked')).toHaveCount(visibleCount);
    await expect(page.locator('.board__card.is-bulk-selected')).toHaveCount(visibleCount);
    await expect(page.locator('[data-action="bulk-delete"]')).toHaveText(
      visibleCount === 1 ? 'Apagar 1 item' : `Apagar ${visibleCount} itens`
    );

    await search.fill('');
    await expect(page.locator('[data-action="bulk-toggle"]:checked')).toHaveCount(visibleCount);
  });

  test('Acervo: checkbox does not open the inspector', async ({ page }) => {
    await mockCatalogApi(page);
    await page.goto('/admin');
    await expect(page.locator('.board__card').first()).toBeVisible();
    await expect(page.locator('[data-inspector-empty]')).toBeVisible();

    await page.locator('[data-action="bulk-toggle"]').first().check();
    await expect(page.locator('[data-inspector-empty]')).toBeVisible();
    await expect(page.locator('[data-inspector-form]')).toHaveCount(0);
    await expect(page.locator('.board__card').first()).toHaveClass(/is-bulk-selected/);

    await page.locator('.board__card').first().locator('[data-action="select"]').click();
    await expect(page.locator('[data-inspector-form]')).toBeVisible();
    await expect(page.locator('[data-action="bulk-toggle"]').first()).toBeChecked();
  });

  test('Acervo: dismissing confirm leaves the catalog untouched', async ({ page }) => {
    await mockCatalogApi(page);
    await page.goto('/admin');
    await expect(page.locator('.board__card').first()).toBeVisible();

    const before = await totalCount(page);
    await markFirstCards(page, 2);

    page.once('dialog', (dialog) => {
      void dialog.dismiss();
    });
    await page.locator('[data-action="bulk-delete"]').click();

    await expect(page.locator('[data-total-count]')).toHaveText(String(before));
    await expect(page.locator('[data-action="save"]')).toBeDisabled();
    await expect(page.locator('[data-action="bulk-delete"]')).toBeEnabled();
    await expect(page.locator('.board__card.is-bulk-selected')).toHaveCount(2);
  });
});
