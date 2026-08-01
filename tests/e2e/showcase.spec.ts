import { test, expect } from '@playwright/test';

test.describe('Showcase Route', () => {
  test('should render leticia-piercer case with content layer data', async ({ page }) => {
    const response = await page.goto('/showcase/leticia-piercer');

    expect(response?.status()).toBe(200);

    const title = page.locator('h1.showcase-layout__title');
    await expect(title).toBeVisible();
    await expect(title).toHaveText('Letícia Piercer');

    const mediaItems = page.locator('.showcase-media');
    await expect(mediaItems).toHaveCount(3);

    const images = page.locator('.showcase-media__image');
    await expect(images).toHaveCount(2);

    const video = page.locator('.showcase-media__video');
    await expect(video).toHaveCount(1);
    await expect(video).toHaveAttribute('autoplay', '');
  });
});
