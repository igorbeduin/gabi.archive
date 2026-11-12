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

    await item.hover({ force: true });
    await expect.poll(() => tag.evaluate((el) => getComputedStyle(el).opacity)).toBe('1');

    const style = await tag.evaluate((el) => {
      const cs = getComputedStyle(el);
      return {
        bg: cs.backgroundColor,
        color: cs.color,
        radius: Number.parseFloat(cs.borderRadius),
      };
    });
    // $color-bg-pink (#ffc6f8), texto preto, cantos arredondados.
    expect(style.bg).toMatch(/rgb\(\s*255,\s*198,\s*248\s*\)/);
    expect(style.color).toMatch(/rgb\(\s*26,\s*26,\s*26\s*\)/);
    expect(style.radius).toBeGreaterThan(0);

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

  test('item sem ano no banco mostra só o título na etiqueta', async ({ page }) => {
    await page.goto('/archive');
    const item = page.locator('[data-archive-set] .archive-item[data-archive-date=""]').first();
    await expect(item).toHaveCount(1);
    const lines = item.locator('.archive-item__tooltip span');
    await expect(lines).toHaveCount(1);
    await expect(lines.first()).toHaveClass(/archive-item__title/);
  });

  test('Lightbox: peça de ~1018 px centrada, fundo desfocado, "x" pixelado e etiqueta', async ({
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
    const imgBox = await img.evaluate((el) => el.getBoundingClientRect().toJSON());
    expect(Math.abs(imgBox.width - 1018)).toBeLessThanOrEqual(TOLERANCE_PX);
    expect(Math.abs(imgBox.left + imgBox.width / 2 - 960)).toBeLessThanOrEqual(2);
    expect(Math.abs(imgBox.top + imgBox.height / 2 - 540)).toBeLessThanOrEqual(2);
    // Peça em retrato: sangra acima e abaixo da tela.
    if (imgBox.height > 1080) {
      expect(imgBox.top).toBeLessThan(0);
      expect(imgBox.bottom).toBeGreaterThan(1080);
    }

    const blur = await dialog.evaluate(
      (el) =>
        getComputedStyle(el).backdropFilter ||
        getComputedStyle(el).getPropertyValue('-webkit-backdrop-filter')
    );
    expect(blur).toMatch(/blur\(/);

    // "x" em fonte pixelada, num quadrado pequeno no canto superior direito visível da peça.
    const glyph = close.locator('.archive-lightbox__close-glyph');
    await expect(glyph).toHaveText('x');
    expect(await glyph.evaluate((el) => getComputedStyle(el).fontFamily)).toContain(
      'PF Pixel Script'
    );
    const closeBox = await close.evaluate((el) => el.getBoundingClientRect().toJSON());
    expect(Math.abs(closeBox.width - closeBox.height)).toBeLessThanOrEqual(1);
    expect(closeBox.width).toBeLessThanOrEqual(48);
    expect(Math.abs(closeBox.right - imgBox.right)).toBeLessThanOrEqual(2);
    expect(closeBox.top).toBeGreaterThanOrEqual(Math.max(0, imgBox.top) - 1);
    expect(closeBox.top).toBeLessThanOrEqual(Math.max(0, imgBox.top) + 2);

    // A mesma etiqueta rosa no canto inferior direito visível da peça.
    const caption = dialog.locator('[data-archive-lightbox-caption]');
    await expect(caption).toBeVisible();
    await expect(dialog.locator('[data-archive-lightbox-date]')).toHaveText(expectedDate ?? '');
    const capBox = await caption.evaluate((el) => el.getBoundingClientRect().toJSON());
    expect(Math.abs(capBox.right - imgBox.right)).toBeLessThanOrEqual(2);
    expect(Math.abs(capBox.bottom - Math.min(1080, imgBox.bottom))).toBeLessThanOrEqual(2);
    expect(
      Number.parseFloat(await caption.evaluate((el) => getComputedStyle(el).borderRadius))
    ).toBeGreaterThan(0);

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
