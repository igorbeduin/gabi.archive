import { expect, test } from '@playwright/test';

test.describe('DynamicTitle case preservation (item M6-03)', () => {
  /**
   * `.dynamic-title__display` força minúsculas por padrão — correto para
   * rótulos de uma palavra ("Archive"), mas destrói a capitalização interna
   * de nomes próprios compostos. `preserveCase` existe para os Cases do
   * ProjectCard, que usam nomes como este.
   */
  test('Case titles on Branding should keep internal capitalization', async ({ page }) => {
    await page.goto('/branding');

    const display = page.locator('.video-hover-trigger .dynamic-title__display').first();
    await expect(display).toHaveCSS('text-transform', 'none');
  });

  test('Menu labels should keep the default lowercase treatment', async ({ page }) => {
    await page.goto('/about');

    const display = page.locator('.nav-drawer__link .dynamic-title__display').first();
    await expect(display).toHaveCSS('text-transform', 'lowercase');
  });
});

test.describe('ProjectCard halo reacts to hover (item M6-03)', () => {
  test('title should have no visible outline at rest', async ({ page }) => {
    await page.goto('/branding');

    const pixel = page.locator('.video-hover-trigger .dynamic-title__pixel').first();
    const width = await pixel.evaluate((el) =>
      getComputedStyle(el).getPropertyValue('--outline-width')
    );
    expect(width.trim()).toBe('0px');
  });

  test('title should gain a white halo on hover', async ({ page }) => {
    await page.goto('/branding');

    const trigger = page.locator('.video-hover-trigger').first();
    await trigger.hover();

    const pixel = trigger.locator('.dynamic-title__pixel').first();
    await expect(pixel).toHaveCSS('--outline-width', '20px');
  });

  test('title should gain the halo on keyboard focus too (item 7.14)', async ({ page }) => {
    await page.goto('/branding');

    const trigger = page.locator('.video-hover-trigger').first();
    await trigger.focus();

    const pixel = trigger.locator('.dynamic-title__pixel').first();
    await expect(pixel).toHaveCSS('--outline-width', '20px');
  });
});

test.describe('ResponsiveImage width/height (item 7.20)', () => {
  test('Archive items should render with intrinsic dimensions from placeholders.json', async ({
    page,
  }) => {
    await page.goto('/archive');

    const img = page.locator('.archive-item__image img').first();
    await expect(img).toHaveAttribute('width', /\d+/);
    await expect(img).toHaveAttribute('height', /\d+/);
  });

  test('Showcase images should render with intrinsic dimensions from content collection', async ({
    page,
  }) => {
    await page.goto('/showcase/leticia-piercer');

    // `.showcase-media__image` também está no <img> do GIF (sem
    // ResponsiveImage por baixo); `img` restrito ao filho pega só o caso do
    // <ResponsiveImage>, que é onde width/height entram.
    const img = page.locator('.showcase-media__image img').first();
    await expect(img).toHaveAttribute('width', '1448');
    await expect(img).toHaveAttribute('height', '1343');
  });
});

test.describe('AVIF source (item 7.6/M6-03)', () => {
  test('should offer an AVIF source before the WebP fallback', async ({ page }) => {
    await page.goto('/archive');

    const sources = page.locator('.archive-item__image picture source');
    await expect(sources.first()).toHaveAttribute('type', 'image/avif');
    await expect(sources.nth(1)).toHaveAttribute('type', 'image/webp');
  });
});
