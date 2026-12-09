import { expect, test } from './fixtures/test';

/**
 * Prioridade alta no Acervo (#696): só as peças que o celular mostra ao abrir, uma por fileira. Antes
 * saíam 4 (`index < 2` em cada fileira), e a segunda de cada uma fica fora da tela.
 */
const PHONES = [
  // O celular do Lighthouse e o iPhone dos números da #644.
  { width: 412, height: 823 },
  { width: 375, height: 812 },
];

/** A segunda coluna encosta na borda (412 px): menos que isto não é peça visível. */
const MIN_VISIBLE_PX = 8;

for (const viewport of PHONES) {
  test.describe(`${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport });

    test('a prioridade alta é exatamente a das peças visíveis no celular (#696)', async ({
      page,
    }) => {
      test.skip(test.info().project.name !== 'chromium', 'o HTML do servidor é o mesmo');
      await page.goto('/archive');
      const pieces = await page.locator('.archive-item').evaluateAll(
        (items, min) =>
          items.map((item) => {
            const rect = item.getBoundingClientRect();
            const img = item.querySelector('img');
            return {
              visible: Math.min(rect.right, innerWidth) - Math.max(rect.left, 0) >= min,
              high: img?.getAttribute('fetchpriority') === 'high',
              lazy: img?.getAttribute('loading') === 'lazy',
            };
          }),
        MIN_VISIBLE_PX
      );
      expect(pieces.filter((piece) => piece.visible)).toHaveLength(2);
      expect(pieces.map((piece) => piece.high)).toEqual(pieces.map((piece) => piece.visible));
      expect(pieces.filter((piece) => piece.visible && piece.lazy)).toEqual([]);
    });
  });
}
