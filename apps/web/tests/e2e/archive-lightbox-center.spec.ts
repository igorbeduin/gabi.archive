import { expect, type Page, test } from './fixtures/test';

/**
 * Lightbox do Acervo no centro da tela (#449): a principal cabe inteira em ~960 × 820, a caixa
 * rosa de cantos retos sai do canto superior direito da coluna e o conjunto fica centralizado.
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
    return {
      img: rect('[data-archive-lightbox-img]'),
      column: rect('[data-archive-lightbox-images]'),
      caption: rect('[data-archive-lightbox-caption]'),
      close: rect('[data-archive-lightbox-close]'),
      scrolls: column ? column.scrollHeight > column.clientHeight : false,
      radius: caption ? getComputedStyle(caption).borderRadius : '',
      widths: [...document.querySelectorAll('[data-archive-lightbox-images] img')].map(
        (img) => img.getBoundingClientRect().width
      ),
    };
  });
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

        // "x" no canto superior direito da imagem.
        expect(Math.abs(m.close.right - m.img.right)).toBeLessThanOrEqual(1);
        expect(Math.abs(m.close.top - m.img.top)).toBeLessThanOrEqual(1);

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
