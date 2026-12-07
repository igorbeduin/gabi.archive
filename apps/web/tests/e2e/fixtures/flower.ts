import { expect, type Page } from './test';

/**
 * A flor do menu como ela aparece na tela (#708, #748): a imagem é a branca, e a cor vem de um
 * filtro SVG (`nav-flower-tint-*` do `NavMenu`). Por isso a cor se mede na captura do ícone, e não
 * desenhando a imagem num canvas (que ignora o filtro do CSS).
 */

const LOAD_TIMEOUT = 10_000;

const icon = (page: Page) => page.locator('#nav-trigger img.nav-trigger__icon');

/** A flor carregada: o arquivo e o filtro em uso. */
export async function flowerImage(page: Page): Promise<{ src: string; filter: string }> {
  const img = icon(page);
  await expect
    .poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0), {
      timeout: LOAD_TIMEOUT,
    })
    .toBe(true);
  return img.evaluate((el: HTMLImageElement) => ({
    src: el.currentSrc,
    filter: getComputedStyle(el).filter,
  }));
}

/**
 * Fração dos pixels da captura do ícone a ±3 por canal de `hex`: o preenchimento da flor ocupa
 * perto de metade da caixa de 120 × 107; o fundo da página e as letras pretas ficam de fora.
 */
export async function flowerShare(page: Page, hex: string): Promise<number> {
  const png = await icon(page).screenshot({ animations: 'disabled' });
  return page.evaluate(
    async ({ base64, hex }) => {
      const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
      const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const context = canvas.getContext('2d') as OffscreenCanvasRenderingContext2D;
      context.drawImage(bitmap, 0, 0);
      const target = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
      const { data } = context.getImageData(0, 0, bitmap.width, bitmap.height);
      let near = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (target.every((channel, c) => Math.abs(data[i + c] - channel) <= 3)) {
          near++;
        }
      }
      return near / (data.length / 4);
    },
    { base64: png.toString('base64'), hex }
  );
}
