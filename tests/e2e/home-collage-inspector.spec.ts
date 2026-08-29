import { expect, test } from '@playwright/test';

async function settle(page: import('@playwright/test').Page) {
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(400);
}

test.describe('Home collage inspector HUD', () => {
  test('star inspector does not overlap its own knobs or cover most of the star', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.addInitScript(() => {
      localStorage.setItem('gabi-debug', '1');
    });
    await page.goto('/');
    await settle(page);

    const star = page.locator('[data-collage-editor-item="star-right-gif"]');
    const inspector = page.locator('[data-collage-inspector="star-right-gif"]');
    await expect(star).toBeVisible();
    await inspector.locator('[data-collage-edit-toggle]').click();
    await expect(star).toHaveAttribute('data-collage-editing', 'true');

    await expect(inspector).toBeVisible();
    await expect(inspector.locator('[data-collage-inspector-group="position"]')).toBeVisible();
    await expect(inspector.locator('[data-collage-x-input]')).toBeVisible();
    await expect(inspector.locator('[data-collage-rotation-input]')).toBeVisible();

    const metrics = await page.evaluate(() => {
      const item = document.querySelector<HTMLElement>(
        '[data-collage-editor-item="star-right-gif"]'
      );
      const card = document.querySelector<HTMLElement>('[data-collage-inspector="star-right-gif"]');
      const img = item?.querySelector('img');
      const knobs = [
        ...(card?.querySelectorAll<HTMLElement>(
          '[data-collage-drag-handle], [data-collage-rotate-handle], [data-collage-x-inc], [data-collage-scale-inc]'
        ) ?? []),
      ];
      if (!item || !card || !img || knobs.length < 2) {
        return null;
      }
      const hits = (a: DOMRect, b: DOMRect) =>
        a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
      const overlapArea = (a: DOMRect, b: DOMRect) => {
        const w = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
        const h = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
        return w * h;
      };
      let knobsOverlap = false;
      for (let i = 0; i < knobs.length; i += 1) {
        for (let j = i + 1; j < knobs.length; j += 1) {
          if (hits(knobs[i].getBoundingClientRect(), knobs[j].getBoundingClientRect())) {
            knobsOverlap = true;
          }
        }
      }
      const imgBox = img.getBoundingClientRect();
      const cardBox = card.getBoundingClientRect();
      const imgArea = Math.max(1, imgBox.width * imgBox.height);
      return {
        knobsOverlap,
        coverRatio: overlapArea(imgBox, cardBox) / imgArea,
        cardOnStage: Boolean(card.closest('.collage') && !item.contains(card)),
      };
    });

    expect(metrics).not.toBeNull();
    expect(metrics?.knobsOverlap).toBe(false);
    expect(metrics?.coverRatio).toBeLessThan(0.5);
    expect(metrics?.cardOnStage).toBe(true);
  });
});
