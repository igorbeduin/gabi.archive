import { expect, test } from './fixtures/test';

/**
 * Acervo como no Figma (#356), em 1920 × 1080: as duas linhas da grade, a caixa
 * 4:5 de cada peça, a etiqueta rosa de ano e título e o Lightbox.
 */
const TOLERANCE_PX = 10;

test.describe('Acervo como no Figma (#356)', () => {
  test.use({ viewport: { width: 1920, height: 1080 } });

  test('grade: linhas, caixa das peças e início da primeira coluna', async ({ page }) => {
    await page.goto('/archive');
    const items = page.locator('[data-archive-set] .archive-item');
    await expect(items.first()).toBeVisible();

    const rows = await page.evaluate(() => {
      const box = (selector: string) => {
        const els = [...document.querySelectorAll(selector)];
        const rects = els.map((el) => el.getBoundingClientRect());
        return {
          top: Math.min(...rects.map((r) => r.top)),
          bottom: Math.max(...rects.map((r) => r.bottom)),
          first: rects[0],
          second: rects[1],
        };
      };
      return {
        top: box('[data-archive-set] .archive-gallery__row--top .archive-item'),
        bottom: box('[data-archive-set] .archive-gallery__row--bottom .archive-item'),
      };
    });

    // Linha de cima de y 131 a 519; a de baixo de 557 a 940.
    expect(Math.abs(rows.top.top - 131)).toBeLessThanOrEqual(TOLERANCE_PX);
    expect(Math.abs(rows.top.bottom - 519)).toBeLessThanOrEqual(TOLERANCE_PX);
    expect(Math.abs(rows.bottom.top - 557)).toBeLessThanOrEqual(TOLERANCE_PX);
    expect(Math.abs(rows.bottom.bottom - 940)).toBeLessThanOrEqual(TOLERANCE_PX);

    // Caixa ~302 × 378 e primeira coluna em x ~195. O Figma tem passos irregulares
    // (297, 318, 317, 343; média ~319); a grade usa um passo uniforme na média.
    const first = rows.top.first;
    expect(Math.abs(first.width - 302)).toBeLessThanOrEqual(TOLERANCE_PX);
    expect(Math.abs(first.height - 378)).toBeLessThanOrEqual(TOLERANCE_PX);
    expect(Math.abs(first.left - 195)).toBeLessThanOrEqual(TOLERANCE_PX);
    const step = rows.top.second.left - first.left;
    expect(Math.abs(step - 319)).toBeLessThanOrEqual(TOLERANCE_PX);
  });

  test('cada imagem fica centrada na caixa, com a própria proporção', async ({ page }) => {
    await page.goto('/archive');
    await expect(page.locator('[data-archive-set] .archive-item').first()).toBeVisible();

    const pieces = await page.locator('[data-archive-set] .archive-item').evaluateAll((els) =>
      els.map((el) => {
        const box = el.getBoundingClientRect();
        const piece = (
          el.querySelector('.archive-item__piece') as HTMLElement
        ).getBoundingClientRect();
        const w = Number(el.getAttribute('data-archive-width'));
        const h = Number(el.getAttribute('data-archive-height'));
        return {
          dx: Math.abs(box.left + box.width / 2 - (piece.left + piece.width / 2)),
          dy: Math.abs(box.top + box.height / 2 - (piece.top + piece.height / 2)),
          fits: piece.width <= box.width + 1 && piece.height <= box.height + 1,
          touches:
            Math.abs(piece.width - box.width) <= 1 || Math.abs(piece.height - box.height) <= 1,
          aspectError: w && h ? Math.abs(piece.width / piece.height - w / h) : 0,
        };
      })
    );

    for (const p of pieces) {
      expect(p.dx).toBeLessThanOrEqual(1);
      expect(p.dy).toBeLessThanOrEqual(1);
      expect(p.fits).toBe(true);
      expect(p.touches).toBe(true);
      expect(p.aspectError).toBeLessThan(0.02);
    }
  });

  test('etiqueta rosa de ano e título sobre o canto inferior direito da peça no hover', async ({
    page,
  }) => {
    await page.goto('/archive');
    const item = page.locator('[data-archive-set] .archive-item[data-archive-date$="."]').first();
    const tag = item.locator('.archive-item__tooltip');
    await expect(tag).toHaveCSS('opacity', '0');

    await item.hover();
    await expect.poll(() => tag.evaluate((el) => getComputedStyle(el).opacity)).toBe('1');

    const style = await tag.evaluate((el) => {
      const cs = getComputedStyle(el);
      return {
        bg: cs.backgroundColor,
        color: cs.color,
        radius: Number.parseFloat(cs.borderRadius),
      };
    });
    // $color-bg-pink (#ffc6f7), texto preto, cantos retos (#700).
    expect(style.bg).toMatch(/rgb\(\s*255,\s*198,\s*247\s*\)/);
    expect(style.color).toMatch(/rgb\(\s*26,\s*26,\s*26\s*\)/);
    expect(style.radius).toBe(0);

    const lines = tag.locator('span');
    await expect(lines).toHaveCount(2);
    await expect(lines.nth(0)).toHaveText(/^\d{4}\.$/);
    await expect(lines.nth(1)).toHaveText(/\.$/);

    const { piece, label } = await item.evaluate((el) => ({
      piece: (el.querySelector('.archive-item__piece') as HTMLElement)
        .getBoundingClientRect()
        .toJSON(),
      label: (el.querySelector('.archive-item__tooltip') as HTMLElement)
        .getBoundingClientRect()
        .toJSON(),
    }));
    expect(Math.abs(label.right - piece.right)).toBeLessThanOrEqual(2);
    expect(Math.abs(label.bottom - piece.bottom)).toBeLessThanOrEqual(2);
    expect(label.left).toBeGreaterThan(piece.left);
    expect(label.top).toBeGreaterThan(piece.top);

    // Sem a moldura rosa antiga: no Figma o hover é só a etiqueta.
    await expect(item).toHaveCSS('box-shadow', 'none');
  });

  test('peça cresce ~10% no hover e no foco, sem mexer nas vizinhas (#396)', async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, 'hover só em aparelho com hover de verdade');
    await page.goto('/archive');
    const items = page.locator('[data-archive-set] .archive-gallery__row--top .archive-item');
    const item = items.first();
    await expect(item).toBeVisible();
    const piece = item.locator('.archive-item__piece');
    const rectOf = (selector: string, index: number) =>
      page.evaluate(
        ([sel, i]) =>
          document.querySelectorAll(sel)[i as number].getBoundingClientRect().toJSON() as DOMRect,
        [selector, index] as const
      );
    const pieceSelector = '[data-archive-set] .archive-gallery__row--top .archive-item__piece';
    const neighborSelector = '[data-archive-set] .archive-gallery__row--top .archive-item';

    const before = await rectOf(pieceSelector, 0);
    const neighborBefore = await rectOf(neighborSelector, 1);
    const grown = async () => {
      const r = await rectOf(pieceSelector, 0);
      return (
        Math.abs(r.width - before.width * 1.1) <= 2 && Math.abs(r.height - before.height * 1.1) <= 2
      );
    };
    const restored = async () => {
      const r = await rectOf(pieceSelector, 0);
      return Math.abs(r.width - before.width) <= 2 && Math.abs(r.height - before.height) <= 2;
    };

    // Hover: cresce ~10% em largura e altura; a vizinha fica onde estava.
    await piece.hover();
    await expect.poll(grown).toBe(true);
    const neighborHover = await rectOf(neighborSelector, 1);
    expect(Math.abs(neighborHover.left - neighborBefore.left)).toBeLessThanOrEqual(1);
    expect(Math.abs(neighborHover.top - neighborBefore.top)).toBeLessThanOrEqual(1);
    // A ampliada fica por cima, e a etiqueta continua visível.
    await expect(item).toHaveCSS('z-index', '5');
    await expect(item.locator('.archive-item__tooltip')).toHaveCSS('opacity', '1');

    // Tirar o mouse: volta ao tamanho original.
    await page.mouse.move(5, 1075);
    await expect.poll(restored).toBe(true);

    // Foco por teclado: o mesmo efeito.
    await item.focus();
    await expect.poll(grown).toBe(true);
    const neighborFocus = await rectOf(neighborSelector, 1);
    expect(Math.abs(neighborFocus.left - neighborBefore.left)).toBeLessThanOrEqual(1);
    await item.blur();
    await expect.poll(restored).toBe(true);
  });

  test('item sem ano no banco mostra só o título na etiqueta', async ({ page }) => {
    await page.goto('/archive');
    const item = page.locator('[data-archive-set] .archive-item[data-archive-date=""]').first();
    await expect(item).toHaveCount(1);
    const lines = item.locator('.archive-item__tooltip span');
    await expect(lines).toHaveCount(1);
    await expect(lines.first()).toHaveClass(/archive-item__title/);
  });

  test('Lightbox: peça no centro da tela, fundo desfocado, "x" pixelado e etiqueta', async ({
    page,
  }) => {
    await page.goto('/archive');
    const item = page.locator('[data-archive-set] .archive-item[data-archive-date$="."]').first();
    const expectedDate = await item.getAttribute('data-archive-date');

    // Teclado: Enter abre e põe o foco no X.
    await item.focus();
    await page.keyboard.press('Enter');
    const dialog = page.locator('[data-archive-lightbox]');
    await expect(dialog).toHaveJSProperty('open', true);
    const close = dialog.locator('[data-archive-lightbox-close]');
    await expect(close).toBeFocused();

    const img = dialog.locator('[data-archive-lightbox-img]');
    await expect(img).toBeVisible();
    // Mede depois da carga: o fixture serve um PNG quadrado, que muda a altura da peça.
    await expect
      .poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0))
      .toBe(true);
    const imgBox = await img.evaluate((el) => el.getBoundingClientRect().toJSON());
    // No centro da tela e menor que ela (#449): a principal cabe inteira em ~960 × 820.
    expect(imgBox.width).toBeLessThanOrEqual(961);
    expect(imgBox.height).toBeLessThanOrEqual(821);
    expect(imgBox.top).toBeGreaterThan(0);
    expect(imgBox.bottom).toBeLessThan(1080);

    const blur = await dialog.evaluate(
      (el) =>
        getComputedStyle(el).backdropFilter ||
        getComputedStyle(el).getPropertyValue('-webkit-backdrop-filter')
    );
    expect(blur).toMatch(/blur\(/);

    // "x" em fonte pixelada, num quadrado pequeno.
    const glyph = close.locator('.archive-lightbox__close-glyph');
    await expect(glyph).toHaveText('x');
    expect(await glyph.evaluate((el) => getComputedStyle(el).fontFamily)).toContain(
      'PF Pixel Script'
    );
    const closeBox = await close.evaluate((el) => el.getBoundingClientRect().toJSON());
    expect(Math.abs(closeBox.width - closeBox.height)).toBeLessThanOrEqual(1);
    expect(closeBox.width).toBeLessThanOrEqual(48);

    // A etiqueta rosa virou a caixa à direita da coluna (#417): reta e colada no
    // canto superior direito da peça (#449).
    const caption = dialog.locator('[data-archive-lightbox-caption]');
    await expect(caption).toBeVisible();
    await expect(dialog.locator('[data-archive-lightbox-date]')).toHaveText(expectedDate ?? '');
    const capBox = await caption.evaluate((el) => el.getBoundingClientRect().toJSON());
    expect(capBox.left).toBeGreaterThanOrEqual(imgBox.right - 1);
    expect(Math.abs(capBox.top - imgBox.top)).toBeLessThanOrEqual(1);
    await expect(caption).toHaveCSS('border-radius', '0px');

    // No desktop o "x" fica no canto superior direito da caixa rosa (#480).
    expect(Math.abs(closeBox.right - capBox.right)).toBeLessThanOrEqual(1);
    expect(Math.abs(closeBox.top - capBox.top)).toBeLessThanOrEqual(1);

    // Escape fecha e devolve o foco à peça.
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveJSProperty('open', false);
    await expect(item).toBeFocused();
  });

  test('Lightbox de item sem ano esconde a linha do ano', async ({ page }) => {
    await page.goto('/archive');
    const item = page.locator('[data-archive-set] .archive-item[data-archive-date=""]').first();
    await item.focus();
    await page.keyboard.press('Enter');
    const dialog = page.locator('[data-archive-lightbox]');
    await expect(dialog).toHaveJSProperty('open', true);
    const dateLine = dialog.locator('[data-archive-lightbox-date]');
    await expect(dateLine).toHaveAttribute('hidden', '');
    await expect(dateLine).toHaveCSS('display', 'none');
    await expect(dialog.locator('[data-archive-lightbox-title]')).toBeVisible();
  });
});

test.describe('Acervo sem hover (toque, #396)', () => {
  test.use({ viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true });
  test.skip(({ browserName }) => browserName === 'firefox', 'o Firefox não aceita isMobile');

  test('tocar numa peça não deixa ela ampliada', async ({ page }) => {
    await page.goto('/archive');
    expect(await page.evaluate(() => matchMedia('(hover: hover)').matches)).toBe(false);
    const item = page.locator('[data-archive-set] .archive-item').first();
    await expect(item).toBeVisible();
    const piece = item.locator('.archive-item__piece');

    // O toque abre o Lightbox; fecha pelo X, também com toque.
    await piece.tap();
    const dialog = page.locator('[data-archive-lightbox]');
    await expect(dialog).toHaveJSProperty('open', true);
    await dialog.locator('[data-archive-lightbox-close]').tap();
    await expect(dialog).toHaveJSProperty('open', false);
    // O celular emula o hover depois do toque (eventos de mouse de
    // compatibilidade), e o `tap` do Playwright não: o mouse sobre a peça faz
    // esse papel num aparelho que diz não ter hover.
    await piece.hover();
    await page.waitForTimeout(400); // espera-fixa: provar que a transição de 0.2s não acontece
    await expect(piece).toHaveCSS('transform', 'none');
  });
});

test.describe('Acervo no celular em grade vertical 2 colunas (#892, opção C)', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('começa na margem de 16 px abaixo dos ícones do canto, em 2 colunas na ordem do catálogo e rola na vertical', async ({
    page,
  }) => {
    await page.goto('/archive');
    const gallery = page.locator('#archive-gallery');
    await expect(gallery).toBeVisible();

    const layout = await page.evaluate(() => {
      const corner = document.querySelector('.global-return')?.getBoundingClientRect();
      const galleryEl = document.getElementById('archive-gallery') as HTMLElement;
      const before = getComputedStyle(galleryEl, '::before');
      const items = [...document.querySelectorAll<HTMLElement>('[data-archive-set] .archive-item')]
        .map((el) => {
          const r = el.getBoundingClientRect();
          return {
            order: Number(getComputedStyle(el).order),
            left: r.left,
            right: r.right,
            top: r.top,
            bottom: r.bottom,
            width: r.width,
          };
        })
        .sort((a, b) => a.order - b.order);
      return {
        cornerBottom: corner?.bottom ?? Number.POSITIVE_INFINITY,
        scrollWidth: galleryEl.scrollWidth,
        clientWidth: galleryEl.clientWidth,
        scrollHeight: galleryEl.scrollHeight,
        clientHeight: galleryEl.clientHeight,
        veilContent: before.content,
        veilBackdrop: before.backdropFilter,
        items,
      };
    });

    expect(layout.items.length).toBeGreaterThanOrEqual(4);
    // Sem recuo morto à esquerda (margem de 16 px) e sem overflow horizontal.
    expect(Math.abs(layout.items[0].left - 16)).toBeLessThanOrEqual(2);
    expect(layout.scrollWidth).toBeLessThanOrEqual(layout.clientWidth + 1);
    // Começa logo abaixo da fileira do canto: a flor fica embaixo (#903) e não reserva o topo.
    expect(layout.items[0].top).toBeGreaterThanOrEqual(layout.cornerBottom);
    expect(layout.items[0].top).toBeLessThan(layout.cornerBottom + 32);
    // 2 colunas lado a lado na ordem do catálogo (0 à esquerda, 1 à direita, 2 abaixo de 0).
    expect(Math.abs(layout.items[0].top - layout.items[1].top)).toBeLessThanOrEqual(1);
    expect(layout.items[1].left).toBeGreaterThan(layout.items[0].right);
    expect(layout.items[2].top).toBeGreaterThan(layout.items[0].bottom);
    expect(Math.abs(layout.items[2].left - layout.items[0].left)).toBeLessThanOrEqual(1);
    // Rola na vertical nativamente e possui faixa com blur no topo.
    expect(layout.scrollHeight).toBeGreaterThan(layout.clientHeight);
    expect(layout.veilContent).not.toBe('none');
    expect(layout.veilBackdrop).toContain('blur(');
  });
});
