import { expect, test } from './fixtures/test';

test.describe('Archive item proportions (M6-04)', () => {
  test('items should keep original aspect ratios, not a fixed 50% height', async ({ page }) => {
    await page.goto('/archive');

    const items = page.locator('[data-archive-set] .archive-item');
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

  test('the two rows should start aligned (no horizontal stagger)', async ({ page }) => {
    await page.goto('/archive');

    const top = page.locator('[data-archive-set] .archive-gallery__row--top');
    const bottom = page.locator('[data-archive-set] .archive-gallery__row--bottom');

    const topLeft = await top.evaluate((el) => el.getBoundingClientRect().left);
    const bottomLeft = await bottom.evaluate((el) => el.getBoundingClientRect().left);

    expect(Math.abs(bottomLeft - topLeft)).toBeLessThan(2);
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
  test('tooltip should sit below the pink frame at bottom-right (max 45% width)', async ({
    page,
  }) => {
    await page.goto('/archive');

    const item = page.locator('[data-archive-set] .archive-item').first();
    // force: a flor do menu pode interceptar o centro do primeiro item.
    await item.hover({ force: true });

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

    const { itemBox, tipBox, framePx, tipMaxWidth } = await item.evaluate((el) => {
      const tip = el.querySelector('.archive-item__tooltip') as HTMLElement;
      const ib = el.getBoundingClientRect();
      const tb = tip.getBoundingClientRect();
      const frame =
        Number.parseFloat(getComputedStyle(el).getPropertyValue('--archive-frame')) || 0;
      const rawMax = getComputedStyle(tip).maxWidth;
      // Alguns engines devolvem "45%" em vez do px resolvido.
      const maxW = rawMax.endsWith('%')
        ? (ib.width * Number.parseFloat(rawMax)) / 100
        : Number.parseFloat(rawMax) || 0;
      return {
        itemBox: { right: ib.right, bottom: ib.bottom, width: ib.width },
        tipBox: {
          right: tb.right,
          top: tb.top,
          bottom: tb.bottom,
          left: tb.left,
          width: tb.width,
        },
        framePx: frame,
        tipMaxWidth: maxW,
      };
    });

    // Canto superior direito do tip = canto inferior direito da moldura.
    expect(Math.abs(tipBox.top - (itemBox.bottom + framePx))).toBeLessThanOrEqual(2);
    expect(Math.abs(tipBox.right - (itemBox.right + framePx))).toBeLessThanOrEqual(2);
    expect(Math.abs(tipMaxWidth - itemBox.width * 0.45)).toBeLessThanOrEqual(2);
    expect(tipBox.width).toBeLessThanOrEqual(itemBox.width * 0.45 + 2);
    expect(tipBox.top).toBeGreaterThan(itemBox.bottom);
  });

  test('long tooltip title truncates with ellipsis', async ({ page }) => {
    await page.goto('/archive');

    const longestTitle = await page
      .locator('[data-archive-set] .archive-item')
      .evaluateAll((els) => {
        const titles = els
          .map((el) => el.getAttribute('data-archive-title') || '')
          .sort((a, b) => b.length - a.length);
        return titles[0] || '';
      });
    expect(longestTitle.length).toBeGreaterThan(20);

    const longItem = page
      .locator('[data-archive-set] .archive-item')
      .and(page.locator(`[data-archive-title="${longestTitle}"]`))
      .first();
    await expect(longItem).toBeVisible();
    await longItem.hover({ force: true });
    await expect
      .poll(() =>
        longItem.locator('.archive-item__tooltip').evaluate((el) => getComputedStyle(el).opacity)
      )
      .toBe('1');

    const truncated = await longItem.evaluate((el) => {
      const title = el.querySelector('.archive-item__title');
      if (!(title instanceof HTMLElement)) {
        return false;
      }
      return title.scrollWidth > title.clientWidth + 1;
    });
    expect(truncated).toBe(true);
  });

  test('bottom-row tooltip is not clipped by gallery overflow', async ({ page }) => {
    await page.goto('/archive');

    const bottomItem = page
      .locator('[data-archive-set] .archive-gallery__row--bottom .archive-item')
      .first();
    const tooltip = bottomItem.locator('.archive-item__tooltip');
    await bottomItem.hover({ force: true });
    await expect.poll(() => tooltip.evaluate((el) => getComputedStyle(el).opacity)).toBe('1');

    const metrics = await page.evaluate(() => {
      const gallery = document.getElementById('archive-gallery');
      const item = document.querySelector(
        '[data-archive-set] .archive-gallery__row--bottom .archive-item'
      );
      const tip = item?.querySelector('.archive-item__tooltip');
      if (
        !(gallery instanceof HTMLElement) ||
        !(item instanceof HTMLElement) ||
        !(tip instanceof HTMLElement)
      ) {
        throw new Error('gallery/bottom item/tooltip missing');
      }
      const g = gallery.getBoundingClientRect();
      const t = tip.getBoundingClientRect();
      return {
        tipTop: t.top,
        tipBottom: t.bottom,
        galleryBottom: g.bottom,
      };
    });

    expect(metrics.tipBottom).toBeLessThanOrEqual(metrics.galleryBottom + 1);
    expect(metrics.tipTop).toBeLessThan(metrics.tipBottom);
  });

  test('pink frame should appear on image hover', async ({ page }) => {
    await page.goto('/archive');

    // Moldura no <figure>.archive-item (pai sem overflow:hidden);
    // box-shadow no __image-container era clipado.
    const item = page.locator('[data-archive-set] .archive-item').first();

    const before = await item.evaluate((el) => getComputedStyle(el).boxShadow);
    // Hover com cursor real no centro da imagem
    await item.locator('img').hover({ force: true });
    const boxShadow = () => item.evaluate((el) => getComputedStyle(el).boxShadow);
    // Em repouso a sombra já é rosa, com spread 0: espera mudar, depois confere a cor.
    await expect.poll(boxShadow).not.toEqual(before);
    expect(await boxShadow()).toMatch(/rgb\(\s*255,\s*198,\s*248\s*\)/);
  });

  test('frame and tooltip appear only on hover, not stuck after click (item 7.14)', async ({
    page,
  }) => {
    await page.goto('/archive');

    const item = page.locator('[data-archive-set] .archive-item').first();
    const tooltip = item.locator('.archive-item__tooltip');

    const frameSpread = () =>
      item.evaluate((el) => {
        // Moldura ativa: box-shadow com spread 14px (ver --archive-frame).
        const shadow = getComputedStyle(el).boxShadow;
        const match = shadow.match(/0px\s+0px\s+0px\s+(\d+)px/);
        return match ? Number(match[1]) : 0;
      });
    const tipOpacity = () => tooltip.evaluate((el) => getComputedStyle(el).opacity);

    // Hover → moldura + tooltip visíveis.
    // force: a flor do menu pode interceptar o centro do primeiro item.
    await item.hover({ force: true });
    await expect.poll(tipOpacity).toBe('1');
    expect(await frameSpread()).toBe(14);

    // Sai do hover → some (não fica “selecionado”).
    await page.mouse.move(0, 0);
    await expect.poll(tipOpacity).toBe('0');
    await expect.poll(frameSpread).toBe(0);

    // Click no item e depois sai do hover → não gruda moldura/tooltip.
    await item.click();
    await page.mouse.move(0, 0);
    await expect.poll(tipOpacity).toBe('0');
    await expect.poll(frameSpread).toBe(0);
  });
});

test.describe('Archive finite track (M6-04)', () => {
  test('should stop at the end of the track without looping', async ({ page }) => {
    await page.goto('/archive');

    const gallery = page.locator('#archive-gallery');
    await expect(page.locator('[data-archive-set]')).toHaveCount(1);
    await expect(page.locator('[data-archive-set][inert]')).toHaveCount(0);

    const edges = await gallery.evaluate((el) => {
      const track = document.querySelector('[data-archive-track]');
      const items = [...document.querySelectorAll('[data-archive-set] .archive-item')];
      if (!(track instanceof HTMLElement) || items.length === 0) {
        throw new Error('archive gallery edges missing');
      }
      const paddingLeft = Number.parseFloat(getComputedStyle(track).paddingLeft);
      const paddingRight = Number.parseFloat(getComputedStyle(track).paddingRight);

      el.scrollLeft = 0;
      const startGap = items[0].getBoundingClientRect().left - el.getBoundingClientRect().left;

      el.scrollLeft = el.scrollWidth;
      const lastRight = Math.max(...items.map((item) => item.getBoundingClientRect().right));
      return {
        paddingLeft,
        paddingRight,
        startGap,
        endGap: el.getBoundingClientRect().right - lastRight,
        maxScroll: el.scrollWidth - el.clientWidth,
        scrollLeft: el.scrollLeft,
      };
    });

    expect(edges.maxScroll).toBeGreaterThan(0);
    expect(edges.scrollLeft).toBeGreaterThanOrEqual(edges.maxScroll - 1);
    expect(edges.scrollLeft).toBeLessThanOrEqual(edges.maxScroll + 1);
    expect(edges.paddingLeft).toBeGreaterThan(24);
    expect(edges.paddingRight).toBe(edges.paddingLeft);
    expect(edges.startGap).toBeGreaterThan(24);
    expect(edges.endGap).toBeGreaterThan(24);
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
    await expect(page.locator('[data-archive-set]')).toHaveCount(1);

    const before = await gallery.evaluate((el) => el.scrollLeft);
    // Observer escuta no gallery — wheel no próprio target.
    await gallery.evaluate((el) => {
      el.dispatchEvent(new WheelEvent('wheel', { deltaY: 200, bubbles: true, cancelable: true }));
    });

    await expect.poll(() => gallery.evaluate((el) => el.scrollLeft)).toBeGreaterThan(before);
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

    // HaloTitle empilha duas camadas DynamicTitle (halo + fill); o contrato
    // visível do card é um HaloTitle por Case.
    await expect(page.locator('.video-hover-trigger .project-card__title.halo-title')).toHaveCount(
      3
    );
    await expect(page.locator('.video-hover-trigger .halo-title__fill .dynamic-title')).toHaveCount(
      3
    );
    await expect(page.locator('.project-card__number')).toHaveCount(3);
    await expect(page.locator('.project-card__number').first()).toHaveText('.01');
  });
});
