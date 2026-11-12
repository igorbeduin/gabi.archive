import { expect, test } from '@playwright/test';
import { mockCatalogApi } from './fixtures/catalog-mock';

const colagensFixture = {
  version: 1,
  catalog: 'colagens',
  order: ['flor'],
  items: {
    flor: {
      id: 'flor',
      key: 'colagens/flor',
      alt: 'Flor suave',
      width: 1208,
      height: 1400,
      ext: 'jpg',
      z: 1,
      rotation: -12,
      scale: 1,
    },
  },
};

test.describe('Admin Colagens (/admin/colagens)', () => {
  test.beforeEach(async ({ page }) => {
    await mockCatalogApi(page, { colagens: colagensFixture });
  });

  test('should activate nav, render the list and keep save disabled until dirty', async ({
    page,
  }) => {
    await page.goto('/admin/colagens');

    const nav = page.locator('[data-admin-nav]');
    await expect(nav.locator('[data-nav="colagens"]')).toHaveClass(/is-active/);
    await expect(nav.locator('[data-nav="archive"]')).toBeVisible();

    await expect(page.locator('h1')).toHaveText('Colagens');
    await expect(page.locator('[data-list]')).toBeVisible();
    await expect(page.locator('.board__card')).toHaveCount(1);
    await expect(page.locator('[data-item-title]')).toHaveText('Flor suave');
    await expect(page.locator('[data-total-count]')).toHaveText('1');

    const save = page.locator('[data-action="save"]');
    await expect(save).toBeDisabled();

    await page.locator('[data-action="new"]').click();
    await expect(page.locator('[data-inspector-form]')).toBeVisible();
    await expect(page.locator('[data-field="title"]')).toHaveValue('Nova peça');
    await expect(page.locator('.board__card')).toHaveCount(2);
    await expect(page.locator('[data-total-count]')).toHaveText('2');
    await expect(save).toBeEnabled();
  });
});
