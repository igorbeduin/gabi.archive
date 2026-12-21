import { expect, test } from './fixtures/test';

/**
 * #45 — sentido dos gestos no Acervo (scroll horizontal pelo Observer).
 * Roda/trackpad: delta positivo avança. Arrasto: o conteúdo segue o ponteiro.
 */
test.describe('Archive gesture direction', () => {
  test.beforeEach(async ({ page, isMobile }) => {
    test.skip(isMobile, 'no celular (<= 768 px) o Acervo usa grade vertical nativa (#892)');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto('/archive');
    await expect(page.locator('#archive-gallery')).toBeVisible();
  });

  const scrollLeft = (page: import('@playwright/test').Page) =>
    page.locator('#archive-gallery').evaluate((el) => el.scrollLeft);

  for (const [label, deltaX, deltaY] of [
    ['horizontal trackpad wheel (deltaX > 0)', 200, 0],
    ['vertical wheel (deltaY > 0)', 0, 200],
  ] as const) {
    test(`${label} moves forward`, async ({ page }) => {
      const before = await scrollLeft(page);
      await page.locator('#archive-gallery').evaluate(
        (el, d) => {
          el.dispatchEvent(new WheelEvent('wheel', { ...d, bubbles: true, cancelable: true }));
        },
        { deltaX, deltaY }
      );
      await expect.poll(() => scrollLeft(page)).toBeGreaterThan(before + 100);
    });
  }

  for (const [label, dx, dy] of [
    ['left', -300, 0],
    ['up', 0, -300],
  ] as const) {
    test(`dragging ${label} with the pointer moves forward`, async ({ page, hasTouch }) => {
      // Com touch, o Observer escuta touch events (não pointer): o mouse do
      // Playwright não chega a ele. O caso touch é coberto abaixo.
      test.skip(hasTouch, 'Observer listens to touch events on touch devices');
      // Começa sobre uma peça: é ali que o drag nativo da imagem
      // (`dragstart` → `pointercancel`) cortava o arrasto com o mouse.
      const start = await page.evaluate(() => {
        const imgs = Array.from(document.querySelectorAll('#archive-gallery img'));
        for (const img of imgs) {
          const r = img.getBoundingClientRect();
          const x = r.left + r.width / 2;
          const y = r.top + r.height / 2;
          if (
            x > window.innerWidth * 0.4 &&
            x < window.innerWidth &&
            y > 0 &&
            y < window.innerHeight
          ) {
            return { x, y };
          }
        }
        return null;
      });
      if (!start) {
        throw new Error('no archive image in the viewport to drag from');
      }

      const before = await scrollLeft(page);
      await page.mouse.move(start.x, start.y);
      await page.mouse.down();
      await page.mouse.move(start.x + dx, start.y + dy, { steps: 12 });
      await page.mouse.up();

      // O conteúdo acompanha quase todo o arrasto (300px), não só os
      // primeiros pixels antes de um `pointercancel`.
      await expect.poll(() => scrollLeft(page)).toBeGreaterThan(before + 200);
      await expect(page.locator('[data-archive-lightbox]')).not.toHaveAttribute('open', '');
      await expect(page.locator('body')).not.toHaveAttribute('data-archive-lightbox-open', '');
    });
  }

  test.describe('touch', () => {
    test.use({ hasTouch: true });

    for (const [label, fx, fy] of [
      ['left', -0.4, 0],
      ['up', 0, -0.4],
    ] as const) {
      test(`swiping ${label} moves forward`, async ({ page, browserName }) => {
        test.skip(browserName !== 'chromium', 'touch via CDP');
        const { width, height } = page.viewportSize() ?? { width: 1280, height: 720 };
        const startX = Math.round(width * 0.7);
        const startY = Math.round(height * 0.6);
        const dx = Math.round(width * fx);
        const dy = Math.round(height * fy);

        const before = await scrollLeft(page);
        const cdp = await page.context().newCDPSession(page);
        await cdp.send('Input.dispatchTouchEvent', {
          type: 'touchStart',
          touchPoints: [{ x: startX, y: startY }],
        });
        for (let i = 1; i <= 10; i++) {
          await cdp.send('Input.dispatchTouchEvent', {
            type: 'touchMove',
            touchPoints: [
              { x: Math.round(startX + (dx * i) / 10), y: Math.round(startY + (dy * i) / 10) },
            ],
          });
        }
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });

        // Metade do arrasto já descarta um avanço residual de poucos pixels.
        const travel = Math.abs(dx) + Math.abs(dy);
        await expect.poll(() => scrollLeft(page)).toBeGreaterThan(before + travel / 2);
        await expect(page.locator('[data-archive-lightbox]')).not.toHaveAttribute('open', '');
      });
    }
  });
});
