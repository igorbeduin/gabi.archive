import { expect, test } from '@playwright/test';

async function wheelEvent(page: import('@playwright/test').Page, deltaY: number) {
  await page.evaluate((dy) => {
    window.dispatchEvent(
      new WheelEvent('wheel', {
        deltaY: dy,
        bubbles: true,
        cancelable: true,
      })
    );
  }, deltaY);
}

test.describe('Home Collage Primitives: StarKeychain & GifPlayback', () => {
  test('should render star keychain inside scroll observer', async ({ page }) => {
    await page.goto('/');

    const chaveiro = page.locator('[data-home-chaveiro]');
    await expect(chaveiro).toBeVisible();

    const observer = page.locator('.collage__chaveiro [data-scroll-observer]');
    await expect(observer).toBeVisible();
  });

  test('wheel scrolling on home triggers direction flags and keychain reaction', async ({
    page,
  }) => {
    await page.goto('/');

    const home = page.locator('#home-container');
    await expect(home).toHaveAttribute('data-scrolling-down', 'false');
    await expect(home).toHaveAttribute('data-scrolling-up', 'false');

    // Scroll down
    await wheelEvent(page, 120);
    await expect(home).toHaveAttribute('data-scrolling-down', 'true', { timeout: 2000 });

    // Scroll up
    await wheelEvent(page, -120);
    await expect(home).toHaveAttribute('data-scrolling-up', 'true', { timeout: 2000 });
  });

  test('home gif playback uses posters until scroll triggers decode', async ({ page }) => {
    await page.goto('/');

    const gifPlaybacks = page.locator('[data-gif-playback]');
    const count = await gifPlaybacks.count();
    expect(count).toBeGreaterThan(0);

    const center = page.locator('[data-home-center-portrait]');
    await expect(center).toBeVisible();
    await expect(center).toHaveAttribute('data-gif-src', '/images/gabi.gif');
    await expect(center).toHaveAttribute('src', /gabi-poster\.webp/);

    const centerPlayback = center.locator('xpath=ancestor::*[@data-gif-playback][1]');
    await expect(centerPlayback.locator('canvas.gif-playback__canvas')).toHaveCount(0);

    await wheelEvent(page, 120);

    await expect(centerPlayback.locator('canvas.gif-playback__canvas')).toBeVisible({
      timeout: 8000,
    });
  });
});
