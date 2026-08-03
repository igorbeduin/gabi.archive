import { expect, test } from '@playwright/test';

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
    await expect(images).toHaveCount(3);

    const video = page.locator('.showcase-media__video');
    await expect(video).toHaveCount(0);
  });

  /**
   * O teste acima passava mesmo quando a rota estava quebrada: os três blocos
   * existiam no DOM, recortados pelo `overflow: hidden` do `body` e
   * inalcançáveis. Presença no DOM não é evidência de que algo é visível.
   */
  test('should scroll vertically and reach the last media block', async ({ page }) => {
    await page.goto('/showcase/leticia-piercer');

    const scroller = page.locator('.showcase-layout');

    const { clientHeight, scrollHeight } = await scroller.evaluate((el) => ({
      clientHeight: el.clientHeight,
      scrollHeight: el.scrollHeight,
    }));

    expect(scrollHeight).toBeGreaterThan(clientHeight);

    await scroller.evaluate((el) => el.scrollTo({ top: el.scrollHeight }));

    await expect(page.locator('.showcase-media').last()).toBeInViewport();
  });
});
