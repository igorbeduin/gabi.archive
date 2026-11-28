import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, type Page, test } from './fixtures/test';

/**
 * Amostra de luminância do hover sem decodificar a mídia no thread principal (#656).
 *
 * `drawImage(<img>)` da mídia de hover força um `Decode LazyPixelRef` síncrono da imagem inteira
 * (até 933 ms na medição da #649). A amostra tem de desenhar um `ImageBitmap` criado do arquivo
 * (`createImageBitmap(blob)`, decodificado fora do thread principal), e a cor dos controles
 * continua a mesma: o PNG escuro (a pintura da Langart) deixa o "voltar" claro.
 *
 * A amostra também respeita o EXIF: numa foto girada, a região é a que o `<img>` mostra.
 */

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), 'fixtures');
/** PNG 8×8 rgb(18,32,36): a pintura escura da Langart, medida na produção. */
const DARK_PNG = readFileSync(join(FIXTURES, 'r2-image-dark.png'));
/**
 * JPEG guardado em 60×100 com EXIF Orientation=6 (exibido em 100×60). O quadrante superior
 * esquerdo guardado é escuro e o resto é claro. Depois da rotação, o escuro fica no canto superior
 * direito, atrás do "voltar"; sem a rotação, o mesmo canto é claro.
 */
const EXIF6_JPEG = readFileSync(join(FIXTURES, 'r2-image-exif6.jpg'));

type CanvasProbe = { imageDraws: string[]; bitmapDraws: number; bitmapSources: string[] };

/** O mesmo JPEG sem o segmento APP1 do EXIF: os pixels de antes da rotação. */
function withoutExif(jpeg: Buffer): Buffer {
  const parts: Buffer[] = [jpeg.subarray(0, 2)];
  let at = 2;
  while (at + 4 <= jpeg.length && jpeg[at] === 0xff && jpeg[at + 1] !== 0xda) {
    const length = jpeg.readUInt16BE(at + 2);
    const isExif = jpeg[at + 1] === 0xe1 && jpeg.subarray(at + 4, at + 8).toString() === 'Exif';
    if (!isExif) {
      parts.push(jpeg.subarray(at, at + 2 + length));
    }
    at += 2 + length;
  }
  parts.push(jpeg.subarray(at));
  return Buffer.concat(parts);
}

/** Espia o canvas e o `createImageBitmap` da página. */
async function installCanvasProbe(page: Page) {
  await page.addInitScript(() => {
    const probe: CanvasProbe = { imageDraws: [], bitmapDraws: 0, bitmapSources: [] };
    (window as unknown as { __canvasProbe: CanvasProbe }).__canvasProbe = probe;
    const draw = CanvasRenderingContext2D.prototype.drawImage;
    CanvasRenderingContext2D.prototype.drawImage = function (
      this: CanvasRenderingContext2D,
      ...args: unknown[]
    ) {
      const [source] = args;
      if (source instanceof HTMLImageElement) {
        probe.imageDraws.push(source.currentSrc || source.src);
      } else if (source instanceof ImageBitmap) {
        probe.bitmapDraws += 1;
      }
      return (draw as (...a: unknown[]) => void).apply(this, args);
    } as typeof draw;
    const create = window.createImageBitmap.bind(window);
    window.createImageBitmap = ((source: ImageBitmapSource, ...rest: unknown[]) => {
      probe.bitmapSources.push(source instanceof Blob ? 'blob' : String(source?.constructor?.name));
      return (create as (...a: unknown[]) => Promise<ImageBitmap>)(source, ...rest);
    }) as typeof window.createImageBitmap;
  });
}

async function readProbe(page: Page): Promise<CanvasProbe> {
  return page.evaluate(() => (window as unknown as { __canvasProbe: CanvasProbe }).__canvasProbe);
}

/** A Langart da lista responde com `body`, com o CORS que o r2.dev manda quando há `Origin`. */
async function serveLangartHover(page: Page, contentType: string, body: Buffer) {
  await page.route(/\.r2\.dev\/hover\/langart\./, (route) =>
    route.fulfill({
      status: 200,
      contentType,
      headers: { 'Access-Control-Allow-Origin': '*' },
      body,
    })
  );
}

test.describe('Amostra do hover fora do thread principal (#656)', () => {
  test('o voltar fica claro na Langart sem drawImage do <img> da mídia', async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, 'o hover das listas é só no desktop');

    await installCanvasProbe(page);
    await serveLangartHover(page, 'image/png', DARK_PNG);

    await page.goto('/branding');
    const btn = page.locator('#return-button');
    await expect(btn).not.toHaveAttribute('data-hover-bg');

    await page.locator('.video-hover-trigger').first().hover();
    await expect(btn).toHaveAttribute('data-hover-bg', 'dark', { timeout: 4000 });
    await expect(btn).toHaveCSS('color', 'rgb(245, 245, 240)');

    const probe = await readProbe(page);
    expect(probe.imageDraws.filter((src) => src.includes('/hover/'))).toEqual([]);
    expect(probe.bitmapSources).toContain('blob');
    expect(probe.bitmapDraws).toBeGreaterThan(0);
  });

  test('numa foto com EXIF girado, a amostra lê a região que o <img> mostra', async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, 'o hover das listas é só no desktop');
    await installCanvasProbe(page);
    await serveLangartHover(page, 'image/jpeg', EXIF6_JPEG);
    await page.goto('/branding');

    // A fixture separa as duas leituras: o canto superior direito é escuro depois da rotação e
    // claro antes dela (o mesmo arquivo sem o EXIF).
    const corners = await page.evaluate(
      async ([rotated, raw]) => {
        const cornerLuma = async (base64: string) => {
          const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
          const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }));
          const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
          const context = canvas.getContext('2d');
          if (!context) {
            throw new Error('sem contexto 2d');
          }
          context.drawImage(bitmap, 0, 0);
          const w = Math.round(bitmap.width * 0.15);
          const h = Math.round(bitmap.height * 0.15);
          const { data } = context.getImageData(bitmap.width - w, 0, w, h);
          let sum = 0;
          for (let i = 0; i < data.length; i += 4) {
            sum += (data[i] ?? 0) + (data[i + 1] ?? 0) + (data[i + 2] ?? 0);
          }
          return { size: [bitmap.width, bitmap.height], mean: sum / (data.length / 4) / 3 };
        };
        return { rotated: await cornerLuma(rotated), raw: await cornerLuma(raw) };
      },
      [EXIF6_JPEG.toString('base64'), withoutExif(EXIF6_JPEG).toString('base64')]
    );
    expect(corners.rotated.size).toEqual([100, 60]);
    expect(corners.raw.size).toEqual([60, 100]);
    expect(corners.rotated.mean).toBeLessThan(60);
    expect(corners.raw.mean).toBeGreaterThan(200);
    // O probe conta só o hover daqui em diante.
    await page.evaluate(() => {
      const probe = (window as unknown as { __canvasProbe: CanvasProbe }).__canvasProbe;
      Object.assign(probe, { imageDraws: [], bitmapDraws: 0, bitmapSources: [] });
    });

    const btn = page.locator('#return-button');
    await page.locator('.video-hover-trigger').first().hover();
    await expect(btn).toHaveAttribute('data-hover-bg', 'dark', { timeout: 4000 });
    await expect(btn).toHaveCSS('color', 'rgb(245, 245, 240)');

    const probe = await readProbe(page);
    expect(probe.imageDraws.filter((src) => src.includes('/hover/'))).toEqual([]);
    expect(probe.bitmapSources).toContain('blob');
    expect(probe.bitmapDraws).toBeGreaterThan(0);
  });
});
