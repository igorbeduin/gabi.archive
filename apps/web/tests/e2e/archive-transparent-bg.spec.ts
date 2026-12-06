import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Locator, type Page, test } from './fixtures/test';

/**
 * Peças transparentes do Acervo sobre o cinza do site (#718): atrás de toda imagem da fileira e do
 * Lightbox (principal e auxiliares) vai `$color-bg-light`, o fundo da Home e da /archive, nunca o
 * fundo borrado do Lightbox nem o branco. Usa `aleste-cartazinbloom` do fixture (PNG, duas
 * auxiliares), servida aqui como um PNG 8 × 10 de miolo transparente e borda opaca.
 */

const PIECE = '[data-archive-set] [data-archive-src$="/archive/aleste-cartazinbloom"]';
const TRANSPARENT_PNG = readFileSync(
  join(import.meta.dirname, 'fixtures', 'r2-image-transparent.png')
);

/** `$color-bg-light` lido do token (`packages/styles/_variables.scss`), em `rgb(r, g, b)`. */
function siteBackgroundToken(): { rgb: string; channels: [number, number, number] } {
  const scss = readFileSync(
    join(import.meta.dirname, '..', '..', '..', '..', 'packages', 'styles', '_variables.scss'),
    'utf8'
  );
  const match = scss.match(/^\$color-bg-light:\s*#([0-9a-f]{6})\s*;/im);
  if (!match) {
    throw new Error('$color-bg-light não encontrado em _variables.scss');
  }
  const channels = [0, 2, 4].map((i) => Number.parseInt(match[1].slice(i, i + 2), 16)) as [
    number,
    number,
    number,
  ];
  return { rgb: `rgb(${channels.join(', ')})`, channels };
}

const TOKEN = siteBackgroundToken();

/**
 * Todos os arquivos da peça (principal e auxiliares, em qualquer formato e largura) viram o PNG
 * transparente. O `(?!2)` deixa de fora a outra peça `aleste-cartazinbloom2-2026` do fixture.
 */
async function serveTransparentPiece(page: Page) {
  await page.route(/\/archive\/aleste-cartazinbloom(?!2)[^/]*\.(png|jpg|webp|avif)$/, (route) =>
    route.fulfill({ status: 200, contentType: 'image/png', body: TRANSPARENT_PNG })
  );
}

async function waitLoaded(img: Locator) {
  await img.scrollIntoViewIfNeeded();
  await expect
    .poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0))
    .toBe(true);
}

/** RGB do pixel no centro da imagem, na tela (o miolo do PNG é transparente). */
async function centerPixel(page: Page, img: Locator): Promise<number[]> {
  const box = await img.boundingBox();
  if (!box) {
    throw new Error('imagem sem caixa');
  }
  const png = await page.screenshot({
    animations: 'disabled',
    clip: { x: box.x + box.width / 2 - 1, y: box.y + box.height / 2 - 1, width: 2, height: 2 },
  });
  return page.evaluate(async (base64) => {
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('sem contexto 2d');
    }
    context.drawImage(bitmap, 0, 0);
    return Array.from(context.getImageData(0, 0, 1, 1).data.slice(0, 3));
  }, png.toString('base64'));
}

function expectTokenPixel(rgb: number[]) {
  rgb.forEach((channel, i) => {
    expect(Math.abs(channel - TOKEN.channels[i])).toBeLessThanOrEqual(2);
  });
}

test('o token do fundo do site é cinza, não branco (#718)', () => {
  expect(TOKEN.rgb).not.toBe('rgb(255, 255, 255)');
});

for (const viewport of [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
]) {
  test.describe(`fundo cinza atrás da peça transparente em ${viewport.width} × ${viewport.height} (#718)`, () => {
    test.use({ viewport });

    test('fileira e Lightbox com o fundo do site atrás da imagem', async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await serveTransparentPiece(page);
      await page.goto('/archive');

      // Fileira: a própria `<img>` da peça tem o fundo do site.
      const item = page.locator(PIECE);
      const rowImg = item.locator('img.responsive-image__img');
      await waitLoaded(rowImg);
      await expect(rowImg).toHaveCSS('background-color', TOKEN.rgb);

      // Lightbox: a principal e as auxiliares.
      await item.focus();
      await page.keyboard.press('Enter');
      await expect(page.locator('[data-archive-lightbox]')).toHaveJSProperty('open', true);
      const images = page.locator('[data-archive-lightbox-images] img');
      await expect(images).toHaveCount(3);
      for (const img of await images.all()) {
        await waitLoaded(img);
        await expect(img).toHaveCSS('background-color', TOKEN.rgb);
      }

      // Na tela, o miolo transparente da principal aparece cinza, não o fundo borrado. Reforço
      // apenas: sem peça cinza-escura atrás do centro, o borrão da página também daria o token; a
      // prova é o `toHaveCSS` acima.
      const main = page.locator('[data-archive-lightbox-img]');
      await main.scrollIntoViewIfNeeded();
      expectTokenPixel(await centerPixel(page, main));
    });
  });
}
