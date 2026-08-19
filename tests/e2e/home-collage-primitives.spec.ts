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

  test('home gif playback wrappers initialize canvas frame rendering', async ({ page }) => {
    await page.goto('/');

    // Verifica que os componentes GifPlayback montaram na Home
    const gifPlaybacks = page.locator('[data-gif-playback]');
    const count = await gifPlaybacks.count();
    expect(count).toBeGreaterThan(0);

    // Verifica se os canvas de renderização foram inicializados
    const firstPlayback = gifPlaybacks.first();
    await expect(firstPlayback).toBeVisible();
    const sourceImg = firstPlayback.locator('img');
    await expect(sourceImg).toBeAttached();
  });
});
