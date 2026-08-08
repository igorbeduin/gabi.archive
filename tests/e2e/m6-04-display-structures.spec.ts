import { expect, test } from '@playwright/test';

test.describe('Archive item proportions (M6-04)', () => {
  test('items should keep original aspect ratios, not a fixed 50% height', async ({ page }) => {
    await page.goto('/archive');

    const items = page.locator('[data-archive-set]:not([inert]) .archive-item');
    await expect(items.first()).toBeVisible();

    const heights = await items.evaluateAll((els) =>
      els.map((el) => Math.round(el.getBoundingClientRect().height))
    );

    // Com altura fixa de 50%, todas as peças teriam a mesma altura.
    // Proporção original → pelo menos duas alturas distintas na fileira.
    const unique = new Set(heights);
    expect(unique.size).toBeGreaterThan(1);

    // Nenhuma peça pode ocupar metade exata da galeria (a regra antiga).
    const galleryHeight = await page.locator('#archive-gallery').evaluate((el) => el.clientHeight);
    for (const h of heights) {
      expect(h).toBeLessThan(galleryHeight * 0.48);
    }
  });

  test('the two rows should be horizontally staggered', async ({ page }) => {
    await page.goto('/archive');

    const top = page.locator('[data-archive-set]:not([inert]) .archive-gallery__row--top');
    const bottom = page.locator('[data-archive-set]:not([inert]) .archive-gallery__row--bottom');

    const topLeft = await top.evaluate((el) => el.getBoundingClientRect().left);
    const bottomLeft = await bottom.evaluate((el) => el.getBoundingClientRect().left);

    expect(bottomLeft).toBeGreaterThan(topLeft + 20);
  });

  test('rows should be vertically centered without the old 120px top padding', async ({ page }) => {
    await page.goto('/archive');

    const metrics = await page.evaluate(() => {
      const gallery = document.getElementById('archive-gallery');
      const track = document.querySelector('[data-archive-track]');
      if (!gallery || !(track instanceof HTMLElement)) {
        throw new Error('archive gallery/track missing');
      }
      const g = gallery.getBoundingClientRect();
      const t = track.getBoundingClientRect();
      return {
        spaceAbove: t.top - g.top,
        spaceBelow: g.bottom - t.bottom,
        trackPaddingTop: getComputedStyle(track).paddingTop,
      };
    });

    expect(metrics.trackPaddingTop).toBe('0px');
    // Centro vertical: respiros superior e inferior próximos (tolerância
    // larga — a flor do menu sobrepõe o topo sem entrar no fluxo).
    expect(Math.abs(metrics.spaceAbove - metrics.spaceBelow)).toBeLessThan(80);
  });
});

test.describe('Archive tooltip (M6-04)', () => {
  test('tooltip should be pink with black two-line copy at bottom-right', async ({ page }) => {
    await page.goto('/archive');

    const item = page.locator('[data-archive-set]:not([inert]) .archive-item').first();
    await item.hover();

    const tooltip = item.locator('.archive-item__tooltip');
    await expect(tooltip).toBeVisible();

    const bg = await tooltip.evaluate((el) => getComputedStyle(el).backgroundColor);
    // $color-bg-pink: #ffc6f8
    expect(bg).toMatch(/rgb\(\s*255,\s*198,\s*248\s*\)/);

    const color = await tooltip.evaluate((el) => getComputedStyle(el).color);
    expect(color).toMatch(/rgb\(\s*26,\s*26,\s*26\s*\)/);

    const lines = tooltip.locator('span');
    await expect(lines).toHaveCount(2);
    await expect(lines.nth(0)).toHaveText(/,$/);
    await expect(lines.nth(1)).toHaveText(/\.$/);

    const { itemBox, tipBox } = await item.evaluate((el) => {
      const tip = el.querySelector('.archive-item__tooltip') as HTMLElement;
      const ib = el.getBoundingClientRect();
      const tb = tip.getBoundingClientRect();
      return {
        itemBox: { right: ib.right, bottom: ib.bottom, left: ib.left, top: ib.top },
        tipBox: { right: tb.right, bottom: tb.bottom, left: tb.left, top: tb.top },
      };
    });

    // Canto inferior direito, sobre a imagem (não centralizado abaixo).
    // Em peças estreitas o texto longo pode estender o tooltip para a
    // esquerda — o âncora continua sendo a borda direita/inferior.
    expect(tipBox.right).toBeLessThanOrEqual(itemBox.right + 1);
    expect(tipBox.bottom).toBeLessThanOrEqual(itemBox.bottom + 1);
    expect(tipBox.bottom).toBeGreaterThan((itemBox.top + itemBox.bottom) / 2);
    expect(itemBox.right - tipBox.right).toBeLessThan(itemBox.right - itemBox.left);
  });

  test('tooltip metadata should be reachable by keyboard focus (item 7.14)', async ({ page }) => {
    await page.goto('/archive');

    const item = page.locator('[data-archive-set]:not([inert]) .archive-item').first();
    await item.focus();

    const tooltip = item.locator('.archive-item__tooltip');
    await expect(tooltip).toBeVisible();
    await expect(tooltip).toHaveCSS('opacity', '1');
  });
});

test.describe('Archive infinite carousel (M6-04)', () => {
  test('should loop instead of stopping at the end of the track', async ({ page }) => {
    await page.goto('/archive');

    const gallery = page.locator('#archive-gallery');

    const setCount = await page.locator('[data-archive-set]').count();
    expect(setCount).toBe(2);

    const half = await page
      .locator('[data-archive-set]')
      .first()
      .evaluate((el) => {
        const node = el as HTMLElement;
        const track = node.parentElement as HTMLElement;
        const gap = Number.parseFloat(getComputedStyle(track).gap || '0');
        return node.offsetWidth + gap;
      });

    // Empurra para além do primeiro set — o wrap deve puxar de volta.
    await gallery.evaluate((el, h) => {
      el.scrollLeft = h + 40;
      el.dispatchEvent(new Event('scroll'));
    }, half);

    await page.waitForTimeout(50);

    const scrollLeft = await gallery.evaluate((el) => el.scrollLeft);
    expect(scrollLeft).toBeLessThan(half);
    expect(scrollLeft).toBeGreaterThanOrEqual(0);
  });

  test('should re-init archive scroll after client navigation away and back', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto('/archive');
    await expect(page.locator('#archive-gallery')).toBeVisible();

    await page.locator('#nav-trigger').click();
    await page.locator('.nav-drawer__link[href="/about"]').click();
    await expect(page).toHaveURL(/\/about/);

    await page.locator('#nav-trigger').click();
    await page.locator('.nav-drawer__link[href="/archive"]').click();
    await expect(page).toHaveURL(/\/archive/);

    const gallery = page.locator('#archive-gallery');
    await expect(gallery).toBeVisible();

    const half = await page
      .locator('[data-archive-set]')
      .first()
      .evaluate((el) => {
        const node = el as HTMLElement;
        const track = node.parentElement as HTMLElement;
        const gap = Number.parseFloat(getComputedStyle(track).gap || '0');
        return node.offsetWidth + gap;
      });

    await gallery.evaluate((el, h) => {
      el.scrollLeft = h + 40;
      el.dispatchEvent(new Event('scroll'));
    }, half);

    await page.waitForTimeout(50);

    const scrollLeft = await gallery.evaluate((el) => el.scrollLeft);
    expect(scrollLeft).toBeLessThan(half);
    expect(scrollLeft).toBeGreaterThanOrEqual(0);
  });
});

test.describe('Showcase opens on media (M6-04)', () => {
  test('should not render the full-viewport title screen', async ({ page }) => {
    await page.goto('/showcase/leticia-piercer');

    await expect(page.locator('.showcase-layout__header')).toHaveCount(0);
    await expect(page.locator('h1.showcase-layout__title')).toHaveCount(0);
    await expect(page.locator('.showcase-media').first()).toBeInViewport();
  });
});

test.describe('ProjectCard numbering signature (M6-04/M6-06)', () => {
  test('Branding cards keep DynamicTitle and add suffix numbers', async ({ page }) => {
    await page.goto('/branding');

    await expect(page.locator('.video-hover-trigger .dynamic-title')).toHaveCount(3);
    await expect(page.locator('.project-card__number')).toHaveCount(3);
    await expect(page.locator('.project-card__number').first()).toHaveText('.01');
  });
});
