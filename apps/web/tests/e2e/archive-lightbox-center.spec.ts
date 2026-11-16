import { expect, type Page, test } from './fixtures/test';

/**
 * Lightbox do Acervo no centro da tela (#449): a principal cabe inteira em ~960 × 820, a caixa
 * rosa de cantos retos sai do canto superior direito da coluna e o conjunto fica centralizado.
 * No desktop o "x" fica no canto superior direito da caixa rosa (#480); abaixo de `$bp-desktop`,
 * no canto superior direito da imagem.
 * Dados do fixture: `aleste-cartazinbloom` tem duas auxiliares (a coluna rola); a peça sem
 * `data-archive-images` não tem (a coluna não rola e a caixa encosta na imagem).
 */

const WITH_EXTRA = '[data-archive-set] [data-archive-src$="/archive/aleste-cartazinbloom"]';
const WITHOUT_EXTRA = '[data-archive-set] [data-archive-item]:not([data-archive-images])';

type Rect = {
  left: number;
  right: number;
  top: number;
  bottom: number;
  width: number;
  height: number;
};

async function measure(page: Page, selector: string) {
  const item = page.locator(selector).first();
  await item.focus();
  await page.keyboard.press('Enter');
  const dialog = page.locator('[data-archive-lightbox]');
  await expect(dialog).toHaveJSProperty('open', true);
  const main = dialog.locator('[data-archive-lightbox-img]');
  await expect(main).toBeVisible();
  // Mede depois da carga: o fixture serve um PNG quadrado, que muda a altura da peça.
  await expect
    .poll(() => main.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0))
    .toBe(true);
  return page.evaluate(() => {
    const rect = (selector: string) =>
      document.querySelector(selector)?.getBoundingClientRect().toJSON() as Rect;
    const column = document.querySelector<HTMLElement>('[data-archive-lightbox-images]');
    const caption = document.querySelector<HTMLElement>('[data-archive-lightbox-caption]');
    // Retângulos das linhas de texto (não da caixa do elemento) de cada parte da caixa rosa.
    const lines = (selector: string) => {
      const el = document.querySelector(selector);
      if (!el || (el as HTMLElement).hidden) {
        return [];
      }
      const range = document.createRange();
      range.selectNodeContents(el);
      return [...range.getClientRects()].map((r) => r.toJSON() as Rect);
    };
    return {
      img: rect('[data-archive-lightbox-img]'),
      column: rect('[data-archive-lightbox-images]'),
      caption: rect('[data-archive-lightbox-caption]'),
      close: rect('[data-archive-lightbox-close]'),
      text: [
        ...lines('[data-archive-lightbox-date]'),
        ...lines('[data-archive-lightbox-title]'),
        ...lines('[data-archive-lightbox-description]'),
      ],
      scrolls: column ? column.scrollHeight > column.clientHeight : false,
      radius: caption ? getComputedStyle(caption).borderRadius : '',
      widths: [...document.querySelectorAll('[data-archive-lightbox-images] img')].map(
        (img) => img.getBoundingClientRect().width
      ),
    };
  });
}

type Measure = Awaited<ReturnType<typeof measure>>;

/** Nenhuma linha de data, título ou descrição passa por baixo do "x" (#480). */
function expectTextClearOfClose(m: Measure) {
  expect(m.text.length).toBeGreaterThan(0);
  for (const line of m.text) {
    const overlaps =
      line.left < m.close.right &&
      line.right > m.close.left &&
      line.top < m.close.bottom &&
      line.bottom > m.close.top;
    expect(overlaps).toBe(false);
  }
}

/** Troca textos da peça com auxiliares antes de abrir, como se viessem do banco. */
async function setPieceText(page: Page, data: Record<string, string>) {
  const found = await page.evaluate(
    ({ selector, data }) => {
      const item = document.querySelector<HTMLElement>(selector);
      if (!item) {
        return false;
      }
      Object.assign(item.dataset, data);
      return true;
    },
    { selector: WITH_EXTRA, data }
  );
  expect(found).toBe(true);
}

for (const viewport of [
  { width: 1920, height: 1080 },
  { width: 1366, height: 768 },
]) {
  test.describe(`Lightbox no centro em ${viewport.width} × ${viewport.height} (#449)`, () => {
    test.use({ viewport });

    for (const [name, selector, scrolls] of [
      ['com auxiliares (rola)', WITH_EXTRA, true],
      ['sem auxiliares', WITHOUT_EXTRA, false],
    ] as const) {
      test(`peça ${name}`, async ({ page }) => {
        await page.goto('/archive');
        const m = await measure(page, selector);

        // A principal aparece inteira, no máximo ~960 × 820 e dentro da tela.
        expect(m.img.width).toBeLessThanOrEqual(961);
        expect(m.img.height).toBeLessThanOrEqual(Math.min(0.8 * viewport.height, 820) + 1);
        expect(m.img.top).toBeGreaterThanOrEqual(0);
        expect(m.img.bottom).toBeLessThanOrEqual(viewport.height);
        expect(m.scrolls).toBe(scrolls);
        // As auxiliares (criadas pelo script) têm a largura da principal, sem corte.
        for (const width of m.widths) {
          expect(Math.abs(width - m.img.width)).toBeLessThanOrEqual(1);
        }

        // "x" no canto superior direito da caixa rosa (#480), sem cobrir texto dela.
        expect(Math.abs(m.close.right - m.caption.right)).toBeLessThanOrEqual(1);
        expect(Math.abs(m.close.top - m.caption.top)).toBeLessThanOrEqual(1);
        expectTextClearOfClose(m);

        // Caixa reta, colada na coluna (na imagem quando não rola) e no topo dela.
        expect(m.radius).toBe('0px');
        expect(Math.abs(m.caption.top - m.img.top)).toBeLessThanOrEqual(1);
        expect(Math.abs(m.caption.left - m.column.right)).toBeLessThanOrEqual(1);
        if (!scrolls) {
          expect(Math.abs(m.caption.left - m.img.right)).toBeLessThanOrEqual(1);
        }

        // O conjunto coluna + caixa fica centralizado na tela.
        const left = m.column.left;
        const right = m.caption.right;
        const top = Math.min(m.column.top, m.caption.top);
        const bottom = Math.max(m.column.bottom, m.caption.bottom);
        expect(Math.abs((left + right) / 2 - viewport.width / 2)).toBeLessThanOrEqual(2);
        expect(Math.abs((top + bottom) / 2 - viewport.height / 2)).toBeLessThanOrEqual(2);
      });
    }
  });
}

test.describe('"x" na caixa rosa no desktop (#480)', () => {
  test.use({ viewport: { width: 1366, height: 768 } });

  test('título e descrição longos quebram antes do "x"', async ({ page }) => {
    await page.goto('/archive');
    await setPieceText(page, {
      archiveTitle: 'ALESTE cartazinbloom com um título muito longo '.repeat(3),
      archiveDescription: 'Descrição longa da peça, '.repeat(30),
    });
    const m = await measure(page, WITH_EXTRA);
    expect(Math.abs(m.close.right - m.caption.right)).toBeLessThanOrEqual(1);
    expect(Math.abs(m.close.top - m.caption.top)).toBeLessThanOrEqual(1);
    // O título quebra em mais de uma linha, e nenhuma linha passa por baixo do "x".
    expect(m.text.length).toBeGreaterThan(3);
    expectTextClearOfClose(m);
  });

  test('a caixa rola e o "x" fica no canto, visível e com foco', async ({ page }, testInfo) => {
    await page.goto('/archive');
    await setPieceText(page, { archiveDescription: 'Descrição longa da peça.\n'.repeat(80) });
    await measure(page, WITH_EXTRA);
    const dialog = page.locator('[data-archive-lightbox]');
    const caption = dialog.locator('[data-archive-lightbox-caption]');
    const close = dialog.locator('[data-archive-lightbox-close]');
    // Aberto pelo teclado: o foco visível está no "x".
    await expect(close).toBeFocused();
    await expect(close).toHaveCSS('outline-style', 'solid');

    const overflow = await caption.evaluate((el) => el.scrollHeight - el.clientHeight);
    expect(overflow).toBeGreaterThan(0);
    await caption.evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
    await expect.poll(() => caption.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);

    const [closeBox, captionBox] = await Promise.all([
      close.evaluate((el) => el.getBoundingClientRect().toJSON() as Rect),
      caption.evaluate((el) => el.getBoundingClientRect().toJSON() as Rect),
    ]);
    expect(Math.abs(closeBox.right - captionBox.right)).toBeLessThanOrEqual(1);
    expect(Math.abs(closeBox.top - captionBox.top)).toBeLessThanOrEqual(1);
    await expect(close).toBeInViewport();
    // É o "x" que está no topo daquele ponto, não o texto rolado.
    const onTop = await close.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return hit !== null && el.contains(hit);
    });
    expect(onTop).toBe(true);
    // O "x" escuro sobre o rosa da caixa.
    const glyph = close.locator('.archive-lightbox__close-glyph');
    await expect(glyph).toHaveCSS('color', 'rgb(26, 26, 26)');
    await expect(caption).toHaveCSS('background-color', 'rgb(255, 198, 248)');

    await testInfo.attach('x-na-caixa-rosa', {
      body: await page.screenshot({
        clip: {
          x: Math.max(0, captionBox.left - 8),
          y: Math.max(0, captionBox.top - 8),
          width: captionBox.width + 16,
          height: Math.min(200, captionBox.height + 16),
        },
      }),
      contentType: 'image/png',
    });

    await close.click();
    await expect(dialog).toHaveJSProperty('open', false);
  });
});

for (const viewport of [
  { width: 768, height: 1024 },
  { width: 375, height: 667 },
]) {
  test.describe(`"x" no canto da imagem em ${viewport.width} × ${viewport.height} (#480)`, () => {
    test.use({ viewport });

    test('abaixo do desktop o "x" fica no canto superior direito da imagem', async ({ page }) => {
      await page.goto('/archive');
      const m = await measure(page, WITH_EXTRA);
      expect(Math.abs(m.close.right - m.img.right)).toBeLessThanOrEqual(1);
      expect(Math.abs(m.close.top - m.img.top)).toBeLessThanOrEqual(1);
      // A caixa rosa fica abaixo das imagens, não ao lado do "x".
      expect(m.caption.top).toBeGreaterThan(m.close.bottom);
    });
  });
}
