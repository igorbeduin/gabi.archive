import { armPageLoad } from './fixtures/settle';
import { expect, test } from './fixtures/test';

test.describe('Archive item proportions (M6-04)', () => {
  // #356: a caixa é 4:5 para todas (Figma); a proporção própria fica na peça
  // dentro dela (`archive-figma.spec.ts`).
  test('pieces keep their own aspect ratio inside the 4:5 box', async ({ page }) => {
    await page.goto('/archive');

    const pieces = page.locator('[data-archive-set] .archive-item__piece');
    await expect(pieces.first()).toBeVisible();

    const ratios = await pieces.evaluateAll((els) =>
      els.map((el) => {
        const r = el.getBoundingClientRect();
        return Math.round((r.width / r.height) * 100);
      })
    );
    expect(new Set(ratios).size).toBeGreaterThan(1);

    const galleryHeight = await page.locator('#archive-gallery').evaluate((el) => el.clientHeight);
    const heights = await page
      .locator('[data-archive-set] .archive-item')
      .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height));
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

  test('rows should be vertically centered without the old 120px top padding', async ({
    page,
    isMobile,
  }) => {
    test.skip(
      isMobile,
      'no celular <= 768px o /archive usa grade vertical com topo reservado à flor (#892)'
    );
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
    // Centro vertical: respiros superior e inferior iguais (a flor do menu é
    // fixa, fora do fluxo, e não desloca o trilho; #364, #473).
    expect(Math.abs(metrics.spaceAbove - metrics.spaceBelow)).toBeLessThan(2);
  });
});

test.describe('Archive tooltip (M6-04)', () => {
  test('long tooltip title truncates with ellipsis', async ({ page, isMobile }) => {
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
    await longItem.hover();
    await expect
      .poll(() =>
        longItem.locator('.archive-item__tooltip').evaluate((el) => getComputedStyle(el).opacity)
      )
      .toBe('1');

    // No celular o título mais longo do fixture cabe inteiro: desde a Archivo Narrow (#351,
    // 2534ee1), com o `$text-sm` fluido (~13 px no Pixel 5), ele mede ~144 px, e a etiqueta tem
    // até 90% da peça. Não há o que cortar, e o celular mostra o título todo (#760). Lá o corte se
    // prova com um título mais longo que a etiqueta: o mesmo CSS e a mesma condição.
    const truncated = await longItem.evaluate((el, forceOverflow) => {
      const title = el.querySelector('.archive-item__title');
      if (!(title instanceof HTMLElement)) {
        return false;
      }
      if (forceOverflow) {
        title.textContent = `${title.textContent} ${title.textContent} ${title.textContent}`;
      }
      // Cortado e com reticências: o corte sem `ellipsis` some com o fim do título em silêncio.
      return (
        title.scrollWidth > title.clientWidth + 1 &&
        getComputedStyle(title).textOverflow === 'ellipsis'
      );
    }, isMobile);
    expect(truncated).toBe(true);

    // A etiqueta não passa dos 90% da peça, com corte ou sem. `offsetWidth`: sem o scale(1.1)
    // que o hover aplica na peça.
    const widths = await longItem.evaluate((el) => {
      const tip = el.querySelector('.archive-item__tooltip');
      const piece = el.querySelector('.archive-item__piece');
      if (!(tip instanceof HTMLElement) || !(piece instanceof HTMLElement)) {
        throw new Error('etiqueta ou peça ausente');
      }
      return { tip: tip.offsetWidth, piece: piece.offsetWidth };
    });
    expect(widths.tip).toBeLessThanOrEqual(widths.piece * 0.9 + 1);
  });

  test('bottom-row tooltip is not clipped by gallery overflow', async ({ page }) => {
    await page.goto('/archive');

    const bottomItem = page
      .locator('[data-archive-set] .archive-gallery__row--bottom .archive-item')
      .first();
    const tooltip = bottomItem.locator('.archive-item__tooltip');
    await bottomItem.hover();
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

  test('tooltip appears only on hover, not stuck after click (item 7.14)', async ({ page }) => {
    await page.goto('/archive');

    const item = page.locator('[data-archive-set] .archive-item').first();
    const tooltip = item.locator('.archive-item__tooltip');
    const tipOpacity = () => tooltip.evaluate((el) => getComputedStyle(el).opacity);

    await item.hover();
    await expect.poll(tipOpacity).toBe('1');

    // Sai do hover → some (não fica “selecionado”).
    await page.mouse.move(0, 0);
    await expect.poll(tipOpacity).toBe('0');

    // Click no item e depois sai do hover → não gruda a etiqueta.
    await item.click();
    await page.mouse.move(0, 0);
    await expect.poll(tipOpacity).toBe('0');
  });
});

test.describe('Archive finite track (M6-04)', () => {
  test('should stop at the end of the track without looping', async ({ page, isMobile }) => {
    test.skip(
      isMobile,
      'trilho horizontal é só desktop; no celular <= 768px a rolagem é vertical (#892)'
    );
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

  test('should re-init archive scroll after client navigation away and back', async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, 'Observer horizontal desligado no celular <= 768px (#892)');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto('/archive');
    await expect(page.locator('#archive-gallery')).toBeVisible();

    // O `astro:page-load` do About fecha o menu: o clique na flor vem depois dele (#750).
    const pageLoad = await armPageLoad(page);
    await page.locator('#nav-trigger').click();
    await page.locator('.nav-drawer__link[href="/about"]').click();
    await expect(page).toHaveURL(/\/about/);
    await pageLoad();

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
  test('Branding cards keep DynamicTitle and add prefix numbers (#775)', async ({ page }) => {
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
    await expect(page.locator('.project-card__number').first()).toHaveText('01.');
  });
});
