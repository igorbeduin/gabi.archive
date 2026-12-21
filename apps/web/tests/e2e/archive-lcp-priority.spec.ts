import { settlePage } from './fixtures/settle';
import { expect, test } from './fixtures/test';

/**
 * Prioridade alta no Acervo (#696, #644): só as peças que o celular mostra ao abrir, uma por
 * fileira. Antes saíam 4 (`index < 2` em cada fileira), e a segunda de cada uma fica fora da tela.
 * A conta é feita depois do `settlePage`, com a página parada, como o Lighthouse a vê.
 */
const PHONES = [
  // O celular do Lighthouse (412 × 823, DPR 1,75).
  { name: 'Lighthouse', viewport: { width: 412, height: 823 }, deviceScaleFactor: 1.75 },
  // O iPhone dos números da #644.
  { name: 'iPhone', viewport: { width: 375, height: 812 }, deviceScaleFactor: 3 },
  // O Pixel 5 do projeto `Mobile Chrome`: a segunda coluna entra poucos px na borda (#644).
  { name: 'Pixel 5', viewport: { width: 393, height: 727 }, deviceScaleFactor: 2.75 },
];

/**
 * Fração mínima da caixa do `.archive-item` dentro da tela para a peça contar como visível. A caixa
 * não depende da proporção das peças do fixture; no Pixel 5 a da segunda coluna entra 10 px na
 * borda, uns 5% da largura dela, e não é peça visível.
 */
const MIN_VISIBLE_FRACTION = 0.1;

for (const phone of PHONES) {
  test.describe(`${phone.name} ${phone.viewport.width}x${phone.viewport.height}`, () => {
    test.use({
      viewport: phone.viewport,
      deviceScaleFactor: phone.deviceScaleFactor,
      hasTouch: true,
      isMobile: true,
    });
    test.skip(({ browserName }) => browserName === 'firefox', 'o Firefox não aceita isMobile');
    test.skip(() => test.info().project.name !== 'chromium', 'o HTML do servidor é o mesmo');

    test('a prioridade alta é exatamente a das peças visíveis no celular (#696, #644)', async ({
      page,
    }) => {
      await page.goto('/archive');
      await settlePage(page);
      const pieces = await page.locator('.archive-item').evaluateAll(
        (items, fraction) =>
          items.map((item) => {
            const rect = item.getBoundingClientRect();
            const img = item.querySelector('img');
            const width = Math.min(rect.right, innerWidth) - Math.max(rect.left, 0);
            const height = Math.min(rect.bottom, innerHeight) - Math.max(rect.top, 0);
            return {
              visible: width >= fraction * rect.width && height >= fraction * rect.height,
              high: img?.getAttribute('fetchpriority') === 'high',
              lazy: img?.getAttribute('loading') === 'lazy',
            };
          }),
        MIN_VISIBLE_FRACTION
      );
      // Na grade vertical 2 colunas no celular (#892), as duas primeiras peças (1ª linha)
      // mantêm prioridade alta para o LCP e nenhuma peça visível na 1ª dobra é lazy.
      expect(pieces.filter((piece) => piece.visible).length).toBeGreaterThanOrEqual(4);
      expect(pieces[0]).toMatchObject({ visible: true, high: true, lazy: false });
      expect(pieces.filter((piece) => piece.high)).toHaveLength(2);
      expect(pieces.filter((piece) => piece.high && !piece.visible)).toEqual([]);
      expect(pieces.filter((piece) => piece.visible && piece.lazy)).toEqual([]);
    });
  });
}
