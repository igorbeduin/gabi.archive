import { expect, test } from '@playwright/test';
import { mockCatalogApi } from './fixtures/catalog-mock';

test.describe('Admin Trabalhos (/admin/trabalhos)', () => {
  test.beforeEach(async ({ page }) => {
    await mockCatalogApi(page);
  });

  test('should render sidebar, title, counter and extras inspector', async ({ page }) => {
    await page.goto('/admin/trabalhos');
    await expect(page.locator('.board__card').first()).toBeVisible();

    await expect(page.locator('[data-admin-nav] [data-nav="trabalhos"]')).toHaveClass(/is-active/);
    await expect(page.locator('h1')).toHaveText('Trabalhos');

    const totalCount = page.locator('[data-total-count]');
    const countNumber = Number.parseInt((await totalCount.textContent()) || '0', 10);
    expect(countNumber).toBeGreaterThan(0);

    await expect(page.locator('[data-r2-status]')).toHaveText('R2 Conectado');
    await expect(page.locator('[data-r2-status]')).toHaveClass(/is-connected/);
    await expect(page.locator('[data-catalog-source]')).toHaveCount(0);
    await expect(page.locator('text=Catálogo local')).toHaveCount(0);
    await expect(page.locator('.board__card').first()).toBeVisible();
  });

  test('should redirect /admin/showcase to /admin/trabalhos', async ({ page }) => {
    await page.goto('/admin/showcase');
    await expect(page).toHaveURL(/\/admin\/trabalhos\/?$/);
    await expect(page.locator('h1')).toHaveText('Trabalhos');
  });

  test('should filter cards and open page-assets extras', async ({ page }) => {
    await page.goto('/admin/trabalhos');

    await expect(page.locator('.board__card').first()).toBeVisible();
    const searchInput = page.locator('[data-search-input]');
    const initialCount = await page.locator('.board__card').count();
    expect(initialCount).toBeGreaterThanOrEqual(3);

    await searchInput.fill('Leste');
    await expect(page.locator('.board__card')).toHaveCount(1);
    await expect(page.locator('.board__card').first().locator('[data-item-title]')).toHaveText(
      'A Leste'
    );

    await page.locator('.board__card').first().locator('[data-action="select"]').click();
    await expect(page.locator('[data-showcase-extras]')).toBeVisible();
    await expect(page.locator('[data-showcase-extras] h3')).toHaveText('Assets da página');
  });
});
