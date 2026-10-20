import { expect, test } from '@playwright/test';

/**
 * #45 — sentido dos gestos no Acervo (scroll horizontal pelo Observer).
 * Roda/trackpad: delta positivo avança. Arrasto: o conteúdo segue o ponteiro.
 */
test.describe('Archive gesture direction', () => {
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto('/archive');
    await expect(page.locator('#archive-gallery')).toBeVisible();
  });

  const scrollLeft = (page: import('@playwright/test').Page) =>
    page.locator('#archive-gallery').evaluate((el) => el.scrollLeft);

  test('horizontal trackpad wheel (deltaX > 0) moves forward', async ({ page }) => {
    const before = await scrollLeft(page);
    await page.locator('#archive-gallery').evaluate((el) => {
      el.dispatchEvent(new WheelEvent('wheel', { deltaX: 200, bubbles: true, cancelable: true }));
    });
    await expect.poll(() => scrollLeft(page)).toBeGreaterThan(before);
  });

  for (const [label, dx, dy] of [
    ['left', -300, 0],
    ['up', 0, -300],
  ] as const) {
    test(`dragging ${label} with the pointer moves forward`, async ({ page }) => {
      const box = await page.locator('#archive-gallery').boundingBox();
      if (!box) {
        throw new Error('gallery without box');
      }
      const startX = box.x + box.width * 0.6;
      const startY = box.y + box.height * 0.6;

      const before = await scrollLeft(page);
      await page.mouse.move(startX, startY);
      await page.mouse.down();
      await page.mouse.move(startX + dx, startY + dy, { steps: 12 });
      await page.mouse.up();

      await expect.poll(() => scrollLeft(page)).toBeGreaterThan(before);
      await expect(page.locator('[data-archive-lightbox]')).not.toHaveAttribute('open', '');
    });
  }
});
