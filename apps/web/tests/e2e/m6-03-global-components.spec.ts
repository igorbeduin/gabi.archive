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
  test('title halo layer should be hidden at rest', async ({ page }) => {
    await page.goto('/branding');

    const halo = page
      .locator('.video-hover-trigger .project-card__title .halo-title__halo')
      .first();
    await expect(halo).toHaveCSS('opacity', '0');
  });

  test('title should reveal the white halo on hover', async ({ page }) => {
    await page.goto('/branding');

    const trigger = page.locator('.video-hover-trigger').first();
    await trigger.hover();

    const halo = trigger.locator('.project-card__title .halo-title__halo').first();
    await expect(halo).toHaveCSS('opacity', '1');
  });

  test('title should reveal the halo on keyboard focus too (item 7.14)', async ({ page }) => {
    await page.goto('/branding');

    const trigger = page.locator('.video-hover-trigger').first();
    await trigger.focus();

    const halo = trigger.locator('.project-card__title .halo-title__halo').first();
    await expect(halo).toHaveCSS('opacity', '1');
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
    await expect(img).toHaveAttribute('width', '1920');
    await expect(img).toHaveAttribute('height', '1080');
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
