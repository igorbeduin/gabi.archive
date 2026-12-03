import { expect, test } from './fixtures/test';

/**
 * Estrelinha, chaveiro e estrelas dos rótulos da Home com `object-fit: contain` (#604, #706).
 *
 * O `image-size-responsive` do Lighthouse mede a caixa da imagem antes da escala do home-fit
 * (`transform`) e acusava de baixa resolução as quatro, que na tela do celular têm ~3× os pixels
 * necessários. Imagens sem `object-fit: fill` ficam fora da auditoria. O `contain` só pinta igual
 * ao `fill` enquanto a caixa tiver a proporção do arquivo. Hoje as quatro têm `height: auto`, e a
 * caixa segue o arquivo (um arquivo de outra proporção só muda a altura dela). Uma regra que prenda
 * a altura (`height`, `max-height`, `aspect-ratio`, estiramento em flex/grid) tiraria a caixa da
 * proporção, e sobrariam faixas vazias. Por isso o teste confere as duas coisas, no viewport do
 * projeto e no celular do Lighthouse.
 *
 * Tolerância da proporção: a faixa vazia que o `contain` deixaria, |altura da caixa − largura da
 * caixa × altura/largura do arquivo|, em px de layout antes da escala da Home (que é ≤ 1), não
 * passa de 0,5 px. Menos de meio pixel CSS não aparece; o arredondamento da largura em
 * `calc(1080 / 117 * 100%)` da estrelinha fica em centésimos.
 */
const PIECES = [
  { name: 'estrelinha', selector: '.collage__star--right-gif img' },
  { name: 'chaveiro', selector: 'img[data-home-chaveiro]' },
  // As estrelas dos rótulos, que eram imagens inteiras até a #706.
  { name: 'estrela do DESIGNER', selector: '.collage__text--designer .starred-label__star' },
  { name: 'estrela do ARTISTA', selector: '.collage__text--artista .starred-label__star' },
] as const;

const MAX_LETTERBOX_PX = 0.5;

async function checkPieces(page: import('@playwright/test').Page) {
  await page.goto('/');
  for (const piece of PIECES) {
    const img = page.locator(piece.selector);
    await expect(img, piece.name).toHaveCount(1);
    // Carregada: o `currentSrc` só é o escolhido depois do carregamento.
    await expect
      .poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0), {
        message: `${piece.name} carregada`,
      })
      .toBe(true);
    const box = await img.evaluate(async (el: HTMLImageElement) => {
      const style = getComputedStyle(el);
      // Com `srcset` por largura, o `naturalWidth` do `<img>` vem dividido pela densidade
      // escolhida e arredondado (36 × 38 no celular): os pixels do arquivo vêm de uma cópia sem
      // `srcset` do `currentSrc`, como o Lighthouse faz.
      const file = new Image();
      file.src = el.currentSrc;
      await file.decode();
      return {
        objectFit: style.objectFit,
        // Caixa de layout, antes do transform (escala da Home, giro e tilt não contam).
        width: Number.parseFloat(style.width),
        height: Number.parseFloat(style.height),
        naturalWidth: file.naturalWidth,
        naturalHeight: file.naturalHeight,
      };
    });
    expect(box.objectFit, `${piece.name}: object-fit`).toBe('contain');
    expect(box.width, `${piece.name}: largura da caixa`).toBeGreaterThan(0);
    const letterbox = Math.abs(box.height - (box.width * box.naturalHeight) / box.naturalWidth);
    expect(
      letterbox,
      `${piece.name}: caixa ${box.width} × ${box.height} com proporção diferente do arquivo ` +
        `(${box.naturalWidth} × ${box.naturalHeight}); alguma regra prende a altura?`
    ).toBeLessThanOrEqual(MAX_LETTERBOX_PX);
  }
}

test.describe('Home: imagens fora do image-size-responsive (#604)', () => {
  test('viewport do projeto: object-fit contain e caixa com a proporção do arquivo', async ({
    page,
  }) => {
    await checkPieces(page);
  });

  test.describe('celular do Lighthouse (412 × 823, DPR 1,75)', () => {
    test.use({
      viewport: { width: 412, height: 823 },
      deviceScaleFactor: 1.75,
      isMobile: true,
      hasTouch: true,
    });
    test.skip(({ browserName }) => browserName === 'firefox', 'o Firefox não aceita isMobile');

    test('object-fit contain e caixa com a proporção do arquivo', async ({ page }) => {
      await checkPieces(page);
    });
  });
});
