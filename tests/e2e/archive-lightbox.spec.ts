import { expect, test } from '@playwright/test';

test.describe('Archive lightbox', () => {
  test('clicking an item opens modal with frame, wrapping caption, and closes via X / backdrop / Escape', async ({
    page,
  }) => {
    await page.goto('/archive');

    const item = page.locator('[data-archive-set] [data-archive-item]').first();
    await expect(item).toBeVisible();

    const expectedTitle = await item.getAttribute('data-archive-title');
    expect(expectedTitle).toBeTruthy();
    if (!expectedTitle) {
      throw new Error('missing data-archive-title');
    }

    // force: flor do menu pode interceptar o centro do primeiro item.
    await item.click({ force: true });

    const dialog = page.locator('[data-archive-lightbox]');
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveJSProperty('open', true);

    const img = dialog.locator('[data-archive-lightbox-img]');
    await expect(img).toBeVisible();
    await expect(img).toHaveAttribute('src', /\.(jpe?g|png)$/i);

    const caption = dialog.locator('[data-archive-lightbox-caption]');
    await expect(caption).toBeVisible();
    const captionBg = await caption.evaluate((el) => getComputedStyle(el).backgroundColor);
    // $color-bg-pink: #ffc6f8
    expect(captionBg).toMatch(/rgb\(\s*255,\s*198,\s*248\s*\)/);

    const title = dialog.locator('[data-archive-lightbox-title]');
    await expect(title).toHaveText(expectedTitle);
    const titleWrap = await title.evaluate((el) => {
      const cs = getComputedStyle(el);
      return {
        whiteSpace: cs.whiteSpace,
        textOverflow: cs.textOverflow,
      };
    });
    expect(titleWrap.whiteSpace).not.toBe('nowrap');
    expect(titleWrap.textOverflow).not.toBe('ellipsis');

    const figure = dialog.locator('[data-archive-lightbox-figure]');
    const frameShadow = await figure.evaluate((el) => getComputedStyle(el).boxShadow);
    expect(frameShadow).not.toBe('none');

    const close = dialog.locator('[data-archive-lightbox-close]');
    const closeBg = await close.evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(closeBg).toMatch(/rgb\(\s*255,\s*198,\s*248\s*\)/);

    await close.click();
    await expect(dialog).toHaveJSProperty('open', false);

    await item.click({ force: true });
    await expect(dialog).toHaveJSProperty('open', true);
    // Clique no backdrop (o próprio <dialog>, fora do shell).
    await dialog.click({ position: { x: 4, y: 4 } });
    await expect(dialog).toHaveJSProperty('open', false);

    await item.click({ force: true });
    await expect(dialog).toHaveJSProperty('open', true);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveJSProperty('open', false);
  });
});
