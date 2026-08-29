import { expect, test } from '@playwright/test';

test.describe('Cloudflare R2 Branding & Showcase Media Resolution', () => {
  test('branding directory hover links should resolve valid image URLs and link to showcase', async ({
    page,
  }) => {
    await page.goto('/branding');

    const triggers = page.locator('.video-hover-trigger');
    await expect(triggers.first()).toBeVisible();
    const count = await triggers.count();
    expect(count).toBeGreaterThanOrEqual(3);

    // Verifica que cada card tem um data-video-src resolvido para o Cloudflare R2
    for (let i = 0; i < count; i++) {
      const trigger = triggers.nth(i);
      const videoSrc = await trigger.getAttribute('data-video-src');
      expect(videoSrc).toBeTruthy();
      expect(videoSrc).toContain('.r2.dev/hover/');
    }
  });

  test('trabalhos directory hover links should resolve valid image URLs', async ({ page }) => {
    await page.goto('/trabalhos');

    const triggers = page.locator('.video-hover-trigger');
    await expect(triggers.first()).toBeVisible();
    const count = await triggers.count();
    expect(count).toBeGreaterThanOrEqual(3);

    for (let i = 0; i < count; i++) {
      const trigger = triggers.nth(i);
      const videoSrc = await trigger.getAttribute('data-video-src');
      expect(videoSrc).toBeTruthy();
      expect(videoSrc).toContain('.r2.dev/hover/');
    }
  });

  test('showcase case media should resolve with R2 bucket URL without errors', async ({ page }) => {
    await page.goto('/showcase/leticia-piercer');

    const title = page.locator('h1.visually-hidden');
    await expect(title).toHaveText('Leticila Piercer');

    const mediaSections = page.locator('.showcase-section');
    await expect(mediaSections).toHaveCount(4);

    const firstPicture = page.locator('.showcase-media__image picture').first();
    await expect(firstPicture).toBeVisible();

    const avifSource = firstPicture.locator('source[type="image/avif"]');
    const avifSrcset = await avifSource.getAttribute('srcset');
    expect(avifSrcset).toContain('.r2.dev/showcase/');

    const firstImage = page.locator('.showcase-media__image img').first();
    await expect(firstImage).toBeVisible();

    const imgSrc = await firstImage.getAttribute('src');
    expect(imgSrc).toBeTruthy();
    expect(
      imgSrc?.includes('.r2.dev/showcase/') ||
        imgSrc?.startsWith('/images/showcase/') ||
        imgSrc?.includes('leticia-piercer')
    ).toBe(true);
  });
});
