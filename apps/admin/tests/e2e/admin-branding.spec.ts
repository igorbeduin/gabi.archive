import { expect, test } from '@playwright/test';
import { mockCatalogApi } from './fixtures/catalog-mock';

test.describe('Admin Branding (/admin/branding)', () => {
  test.beforeEach(async ({ page }) => {
    await mockCatalogApi(page);
  });

  test('should render sidebar, title, counter and hover cards', async ({ page }) => {
    await page.goto('/admin/branding');
    await expect(page.locator('.board__card').first()).toBeVisible();

    const nav = page.locator('[data-admin-nav]');
    await expect(nav.locator('[data-nav="branding"]')).toHaveClass(/is-active/);

    await expect(page.locator('h1')).toHaveText('Branding');

    const totalCount = page.locator('[data-total-count]');
    await expect(totalCount).toBeVisible();
    const countNumber = Number.parseInt((await totalCount.textContent()) || '0', 10);
    expect(countNumber).toBeGreaterThan(0);

    const r2Badge = page.locator('[data-r2-status]');
    await expect(r2Badge).toBeVisible();
    await expect(r2Badge).toHaveText('R2 Conectado');
    await expect(r2Badge).toHaveClass(/is-connected/);
    await expect(page.locator('[data-catalog-source]')).toHaveCount(0);
    await expect(page.locator('text=Catálogo local')).toHaveCount(0);

    await expect(page.locator('[data-action="new"]')).toBeVisible();
    await expect(page.locator('[data-action="save"]')).toBeVisible();
  });

  test('should filter branding cards via search input in real time', async ({ page }) => {
    await page.goto('/admin/branding');

    await expect(page.locator('.board__card').first()).toBeVisible();

    const searchInput = page.locator('[data-search-input]');
    const initialCardsCount = await page.locator('.board__card').count();
    expect(initialCardsCount).toBeGreaterThanOrEqual(3);

    await searchInput.fill('Langart');
    const filteredCards = page.locator('.board__card');
    await expect(filteredCards).toHaveCount(1);
    await expect(filteredCards.first().locator('[data-item-title]')).toHaveText('Langart');

    await searchInput.fill('');
    await expect(page.locator('.board__card')).toHaveCount(initialCardsCount);
  });

  test('should open inspector and fill title and slug', async ({ page }) => {
    await page.goto('/admin/branding');
    await expect(page.locator('.board__card').first()).toBeVisible();

    await page.locator('[data-action="new"]').click();
    await expect(page.locator('[data-inspector-form]')).toBeVisible();
    await expect(page.locator('[data-showcase-extras]')).toBeVisible();

    await page.locator('[data-field="title"]').fill('Estúdio Aurora');
    await expect(page.locator('[data-field="slug"]')).toHaveValue('estudio-aurora');
  });

  test('should allow reordering branding cases with move up and move down buttons', async ({
    page,
  }) => {
    await page.goto('/admin/branding');

    await expect(page.locator('.board__card').nth(1)).toBeVisible();
    const cards = page.locator('.board__card');
    const secondTitle = await cards.nth(1).locator('[data-item-title]').textContent();

    await cards.nth(1).locator('[data-action="move-up"]').click();

    const newFirstTitle = await page
      .locator('.board__card')
      .first()
      .locator('[data-item-title]')
      .textContent();
    expect(newFirstTitle).toBe(secondTitle);

    await expect(page.locator('[data-toast]')).toHaveClass(/is-visible/);
  });
});
