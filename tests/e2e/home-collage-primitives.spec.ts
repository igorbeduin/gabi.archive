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

  test('polaroid poster keeps GIF aspect ratio before scroll decode', async ({ page }) => {
    await page.goto('/');

    const polaroid = page.locator('.collage__polaroid');
    const flower = page.locator('[data-home-right-flower]');
    await expect(flower).toBeVisible();
    await expect(flower).toHaveAttribute('src', /flores-poster\.webp/);

    // No canvas yet — layout must already match 420×525 (ratio 0.8), not the
    // HTML attr box height (525px tall inside a ~150px-wide wrapper).
    await expect(polaroid.locator('canvas.gif-playback__canvas')).toHaveCount(0);

    const box = await polaroid.boundingBox();
    expect(box).toBeTruthy();
    if (!box) return;

    const ratio = box.width / box.height;
    expect(ratio).toBeGreaterThan(0.7);
    expect(ratio).toBeLessThan(0.9);
    expect(box.height).toBeLessThan(280);

    const contato = page.getByRole('navigation', { name: 'Navegação principal' }).getByRole('link', {
      name: /Contato/i,
    });
    await expect(contato).toBeVisible();
  });
});
