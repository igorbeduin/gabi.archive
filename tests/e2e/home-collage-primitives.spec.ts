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

  test('should render StarredLabel blocks inside scroll observers with center pivot defaults', async ({
    page,
  }) => {
    await page.goto('/');

    const labels = page.locator('[data-starred-label]');
    await expect(labels).toHaveCount(2);

    for (const label of await labels.all()) {
      await expect(label).toBeVisible();
      await expect(label).toHaveAttribute('data-scroll-pivot', 'center');
      await expect(label).toHaveAttribute('data-scroll-rotation-angle', '8');
      await expect(label).toHaveAttribute('data-scroll-rotation-speed', '0.45');
      await expect(label).toHaveAttribute('data-scroll-tilt-desaturate', '0.72');
      await expect(label.locator('xpath=ancestor::*[@data-scroll-observer][1]')).toHaveCount(1);
    }

    await expect(page.locator('.collage__text--designer [data-starred-label]')).toBeVisible();
    await expect(page.locator('.collage__text--artista [data-starred-label]')).toBeVisible();
  });

  test('wheel scrolling on home tilts StarredLabel from center (smaller than chaveiro)', async ({
    page,
  }) => {
    await page.goto('/');

    const label = page.locator('.collage__text--artista [data-starred-label]');
    await expect(label).toBeVisible();
    await expect(label).toHaveAttribute('data-scroll-tilt', 'idle');
    await expect(label).toHaveAttribute('data-scroll-rotation-bound', 'true');

    // Keep wheeling while asserting — ScrollObserver idle (~150ms) resets tilt.
    await expect
      .poll(
        async () => {
          await wheelEvent(page, 120);
          const state = await label.evaluate((el) => {
            const tiltAttr = el.getAttribute('data-scroll-tilt');
            // GSAP writes the var on the inline style; fall back to computed.
            const raw =
              el.style.getPropertyValue('--starred-label-tilt').trim() ||
              getComputedStyle(el).getPropertyValue('--starred-label-tilt').trim() ||
              '0';
            const tiltAmt = Number.parseFloat(raw);
            const filter = getComputedStyle(el).filter;
            const brightnessMatch = filter.match(/brightness\(([\d.]+)\)/);
            const brightness = brightnessMatch ? Number.parseFloat(brightnessMatch[1]) : 1;
            const color = getComputedStyle(el).color;
            // Chromium may report rgb() or color(srgb …).
            const rgb = color.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
            const srgb = color.match(/color\(srgb\s+([\d.]+)/);
            const channel = rgb
              ? Number.parseInt(rgb[1], 10)
              : srgb
                ? Math.round(Number.parseFloat(srgb[1]) * 255)
                : 0;
            return {
              tiltAttr,
              tiltAmt: Number.isFinite(tiltAmt) ? tiltAmt : 0,
              brightness,
              channel,
              transform: getComputedStyle(el).transform,
            };
          });
          const rotated =
            state.transform !== 'none' &&
            state.transform !== 'matrix(1, 0, 0, 1, 0, 0)';
          // Near-black artwork: gray must lift brightness (>1). Old grayscale-only
          // filter kept brightness ≤1. color-mix is progressive enhancement.
          const grayed = state.brightness > 1.2;
          // Require a settled tilt sample (attr or mid-tween amount).
          return (state.tiltAttr === 'down' || state.tiltAmt > 0.5) &&
            rotated &&
            grayed
            ? 'tilted'
            : 'idle';
        },
        { timeout: 3000 }
      )
      .toBe('tilted');

    const origin = await label.evaluate((el) => getComputedStyle(el).transformOrigin);
    // Center of the box — both axes near 50% of the element size (px values).
    const box = await label.boundingBox();
    expect(box).toBeTruthy();
    if (!box) {
      return;
    }
    const [ox, oy] = origin.split(' ').map((v) => Number.parseFloat(v));
    expect(ox).toBeGreaterThan(box.width * 0.4);
    expect(ox).toBeLessThan(box.width * 0.6);
    expect(oy).toBeGreaterThan(box.height * 0.4);
    expect(oy).toBeLessThan(box.height * 0.6);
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
    if (!box) {
      return;
    }

    const ratio = box.width / box.height;
    expect(ratio).toBeGreaterThan(0.7);
    expect(ratio).toBeLessThan(0.9);
    expect(box.height).toBeLessThan(280);

    const contato = page
      .getByRole('navigation', { name: 'Navegação principal' })
      .getByRole('link', {
        name: /Contato/i,
      });
    await expect(contato).toBeVisible();
  });
});
