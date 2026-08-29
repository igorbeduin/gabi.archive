import { expect, test } from '@playwright/test';

test.describe('Admin Acervo (/admin)', () => {
  test('should render sidebar, title, counter and R2 badge', async ({ page }) => {
    await page.goto('/admin');

    const nav = page.locator('[data-admin-nav]');
    await expect(nav).toBeVisible();
    await expect(nav.locator('[data-nav="archive"]')).toHaveClass(/is-active/);
    await expect(nav.locator('[data-nav="branding"]')).toBeVisible();
    await expect(nav.locator('[data-nav="trabalhos"]')).toBeVisible();
    await expect(nav.locator('[data-nav="public"]')).toBeVisible();

    await expect(page.locator('h1')).toHaveText('Acervo');

    const totalCount = page.locator('[data-total-count]');
    await expect(totalCount).toBeVisible();
    const countNumber = Number.parseInt((await totalCount.textContent()) || '0', 10);
    expect(countNumber).toBeGreaterThan(0);

    const r2Badge = page.locator('[data-r2-status]');
    await expect(r2Badge).toBeVisible();
    await expect(r2Badge).toContainText('R2');
    await expect(r2Badge).toHaveClass(/is-connected/);

    await expect(page.locator('[data-action="new"]')).toBeVisible();
    await expect(page.locator('[data-action="save"]')).toBeVisible();
  });

  test('should filter cards via search input in real time', async ({ page }) => {
    await page.goto('/admin');

    await expect(page.locator('.board__card').first()).toBeVisible();

    const searchInput = page.locator('[data-search-input]');
    await expect(searchInput).toBeVisible();

    const initialCardsCount = await page.locator('.board__card').count();
    expect(initialCardsCount).toBeGreaterThan(5);

    await searchInput.fill('Cavalo');
    const filteredCount = await page.locator('.board__card').count();

    expect(filteredCount).toBeGreaterThan(0);
    expect(filteredCount).toBeLessThan(initialCardsCount);

    await searchInput.fill('');
    await expect(page.locator('.board__card')).toHaveCount(initialCardsCount);
  });

  test('should open inspector for a new item', async ({ page }) => {
    await page.goto('/admin');
    await expect(page.locator('.board__card').first()).toBeVisible();

    await page.locator('[data-action="new"]').click();
    await expect(page.locator('[data-inspector-form]')).toBeVisible();
    await expect(page.locator('[data-field="title"]')).toHaveValue('Novo item');

    await page.locator('[data-field="title"]').fill('Zine E2E Special Test');
    await expect(page.locator('.board__card').first().locator('[data-item-title]')).toHaveText(
      'Zine E2E Special Test'
    );
  });

  test('should allow reordering items with move up and move down buttons', async ({ page }) => {
    await page.goto('/admin');

    await expect(page.locator('.board__card').nth(1)).toBeVisible();
    const secondCard = page.locator('.board__card').nth(1);
    const secondTitle = await secondCard.locator('[data-item-title]').textContent();

    await secondCard.locator('[data-action="move-up"]').click();

    const newFirstTitle = await page
      .locator('.board__card')
      .first()
      .locator('[data-item-title]')
      .textContent();
    expect(newFirstTitle).toBe(secondTitle);

    const toast = page.locator('[data-toast]');
    await expect(toast).toHaveClass(/is-visible/);
  });
});
