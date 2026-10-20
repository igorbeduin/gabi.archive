import { expect, type Page, test } from '@playwright/test';
import { mockCatalogApi } from './fixtures/catalog-mock';

/** 8×8 JPEG generated locally so thumbnail decode does not depend on the CDN. */
const ARCHIVE_JPG_FIXTURE = Buffer.from(
  '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAUDBAQEAwUEBAQFBQUGBwwIBwcHBw8LCwkMEQ8SEhEPERETFhwXExQaFRERGCEYGh0dHx8fExciJCIeJBweHx7/2wBDAQUFBQcGBw4ICA4eFBEUHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh7/wAARCAAIAAgDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDzWiiivmT9wP/Z',
  'base64'
);

async function mockArchiveImages(page: Page) {
  // Serve the JPEG fixture for every format the card may ask for. A <source>
  // that 404s does not fall back to the <img> — it breaks the image — and the
  // real catalog items are extension-less keys rendered through <picture>.
  // Chromium sniffs the bytes, so JPEG bytes decode under any extension.
  await page.route(/\/archive\/[^/?#]+\.(avif|webp|jpg|png)(\?.*)?$/, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'image/jpeg',
      body: ARCHIVE_JPG_FIXTURE,
    });
  });
}

test.describe('Admin Acervo (/admin)', () => {
  test.beforeEach(async ({ page }) => {
    await mockCatalogApi(page);
    await mockArchiveImages(page);
  });

  test('should render sidebar, title, counter and R2 badge', async ({ page }) => {
    await page.goto('/admin');
    await expect(page.locator('.board__card').first()).toBeVisible();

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
    await expect(r2Badge).toHaveText('R2 Conectado');
    await expect(r2Badge).toHaveClass(/is-connected/);

    await expect(page.locator('[data-catalog-source]')).toHaveCount(0);
    await expect(page.locator('text=Catálogo local')).toHaveCount(0);

    await expect(page.locator('[data-action="new"]')).toBeVisible();
    await expect(page.locator('[data-action="save"]')).toBeVisible();
  });

  test('should show actionable error and no cards when catalog GET returns 503', async ({
    page,
  }) => {
    await page.unroute('**/api/catalogs/*');
    await page.route('**/api/catalogs/*', async (route) => {
      if (route.request().method() !== 'GET') {
        await route.continue();
        return;
      }
      await route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'Binding R2 ausente neste ambiente.' }),
      });
    });

    await page.goto('/admin');

    await expect(page.locator('.board__error')).toBeVisible();
    await expect(page.locator('.board__error')).toContainText(
      'Não foi possível carregar o catálogo do R2'
    );
    await expect(page.locator('[data-action="retry"]')).toBeVisible();
    await expect(page.locator('.board__card')).toHaveCount(0);
    await expect(page.locator('[data-r2-status]')).toHaveText('R2 off');
    await expect(page.locator('[data-r2-status]')).not.toHaveClass(/is-connected/);
    await expect(page.locator('[data-catalog-source]')).toHaveCount(0);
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
    await expect(page.locator('.board__card').first().locator('.board__card-empty')).toHaveText(
      'Sem arquivo'
    );
    await expect(page.locator('.inspector__preview .board__card-empty')).toHaveText(
      'Envie o arquivo'
    );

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

  test('should decode the first card thumbnail and inspector preview', async ({ page }) => {
    await page.goto('/admin');

    const firstCardImg = page.locator('.board__card').first().locator('img');
    await expect(firstCardImg).toBeVisible();
    await expect
      .poll(async () => firstCardImg.evaluate((el) => (el as HTMLImageElement).naturalWidth))
      .toBeGreaterThan(0);

    await page.locator('.board__card').first().locator('[data-action="select"]').click();
    const inspectorPreview = page.locator('.inspector__preview img');
    await expect(inspectorPreview).toBeVisible();
    await expect
      .poll(async () => inspectorPreview.evaluate((el) => (el as HTMLImageElement).naturalWidth))
      .toBeGreaterThan(0);
  });
});
