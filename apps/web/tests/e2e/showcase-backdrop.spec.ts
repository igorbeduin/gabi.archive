import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, type Locator, type Page, R2_PUBLIC, test } from './fixtures/test';

/**
 * #528 (decisão do dono de 18/11/2026): em volta de uma mídia contida do Showcase aparece a própria
 * mídia, ampliada e desfocada, sobre preto; nunca o cinza da página (`#f2f2f2`). A mídia que já está
 * na página é desenhada uma vez numa miniatura de 32 px de largura, e o canvas visível (4× a
 * miniatura) recebe uma vez o desfoque e as cores, sem `filter` do CSS: sem baixar a mídia de novo
 * e sem ler canvas nenhum de volta. O limite de corte da #391 passa a 15%.
 *
 * O fixture de Djs Gostosas tem as três mídias: imagem quase quadrada (843×851; o arquivo servido
 * é o PNG 8×8 cinza do fixture), GIF retrato (600×900; o GIF 1×1 cinza) e vídeo 16:10 (1920×1200;
 * o `r2-video-16x10.webm` daqui, 64×40, preto até 0,1 s e rosa depois). O preto do começo prova que
 * a miniatura do vídeo não é o primeiro quadro.
 */

const DIR = dirname(fileURLToPath(import.meta.url));
const VIDEO = readFileSync(join(DIR, 'fixtures/r2-video-16x10.webm'));
const PNG_16x9 = readFileSync(join(DIR, 'fixtures/r2-image-16x9.png'));

const DESKTOP = { width: 1920, height: 950 };
const PHONE = { width: 390, height: 844 };

type Rgb = [number, number, number];
type BackdropProbe = { reads: number };

/**
 * Antes dos scripts da página: conta os desenhos em cada canvas do fundo e os de cada mídia do case
 * em qualquer canvas (`data-test-draws`), e qualquer leitura de canvas da página (`getImageData`,
 * `toDataURL`, `toBlob`).
 */
async function probeCanvas(page: Page) {
  await page.addInitScript(() => {
    const probe = { reads: 0 };
    (window as unknown as { __backdropProbe: BackdropProbe }).__backdropProbe = probe;
    const context2d = CanvasRenderingContext2D.prototype;
    const drawImage = context2d.drawImage;
    context2d.drawImage = function (this: CanvasRenderingContext2D, ...args: unknown[]) {
      const count = (element: HTMLElement) => {
        element.dataset.testDraws = String(Number(element.dataset.testDraws ?? 0) + 1);
      };
      const { canvas } = this;
      if (canvas.classList.contains('showcase-media__backdrop')) {
        count(canvas);
      }
      const [source] = args;
      if (source instanceof HTMLElement && source.closest('.showcase-media')) {
        count(source);
      }
      return (drawImage as (...a: unknown[]) => void).apply(this, args);
    } as typeof drawImage;
    const countReads = (target: object, name: string) => {
      const record = target as Record<string, (...a: unknown[]) => unknown>;
      const original = record[name];
      record[name] = function (this: unknown, ...args: unknown[]) {
        probe.reads += 1;
        return original.apply(this, args);
      };
    };
    countReads(context2d, 'getImageData');
    countReads(HTMLCanvasElement.prototype, 'toDataURL');
    countReads(HTMLCanvasElement.prototype, 'toBlob');
  });
}

/** Cada URL de mídia do R2 pedida pela página, com quantas vezes. */
function countMediaRequests(page: Page) {
  const counts = new Map<string, number>();
  page.on('request', (request) => {
    const url = request.url();
    if (R2_PUBLIC.test(url)) {
      counts.set(url, (counts.get(url) ?? 0) + 1);
    }
  });
  return counts;
}

/** A cor de cada ponto (px CSS da viewport), lida da captura da tela, decodificada no navegador. */
async function colorsAt(page: Page, points: { x: number; y: number }[]): Promise<Rgb[]> {
  const png = await page.screenshot({ scale: 'css' });
  return page.evaluate(
    async ({ base64, points }) => {
      const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
      const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
      // OffscreenCanvas: fora do `CanvasRenderingContext2D` que a sonda conta.
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const context = canvas.getContext('2d');
      if (!context) {
        throw new Error('sem contexto 2d');
      }
      context.drawImage(bitmap, 0, 0);
      return points.map(({ x, y }) => {
        const [r, g, b] = context.getImageData(Math.round(x), Math.round(y), 1, 1).data;
        return [r, g, b] as [number, number, number];
      });
    },
    { base64: png.toString('base64'), points }
  );
}

/**
 * Os dois pontos do meio das faixas que sobram em volta da mídia contida (em cima e embaixo, ou dos
 * lados), pelo tamanho natural da mídia e o `object-fit: contain`.
 */
async function bandPoints(box: Locator) {
  return box.evaluate((el) => {
    const media = el.querySelector('video') ?? el.querySelector('img');
    if (!media) {
      throw new Error('caixa sem mídia');
    }
    const width = media instanceof HTMLVideoElement ? media.videoWidth : media.naturalWidth;
    const height = media instanceof HTMLVideoElement ? media.videoHeight : media.naturalHeight;
    const rect = el.getBoundingClientRect();
    const scale = Math.min(rect.width / width, rect.height / height);
    const bandX = (rect.width - width * scale) / 2;
    const bandY = (rect.height - height * scale) / 2;
    if (bandX > bandY) {
      const y = rect.top + rect.height / 2;
      return [
        { x: rect.left + bandX / 2, y },
        { x: rect.right - bandX / 2, y },
      ];
    }
    // Faixas em cima e embaixo, a 40% da largura: longe dos controles fixos dos cantos.
    const x = rect.left + rect.width * 0.4;
    return [
      { x, y: rect.top + bandY / 2 },
      { x, y: rect.bottom - bandY / 2 },
    ];
  });
}

/** A seção na tela (rolagem nativa, com movimento reduzido) e a mídia dela pronta para medir. */
async function showSection(page: Page, index: number) {
  const section = page.locator('.showcase-section').nth(index);
  await section.evaluate((el) => el.scrollIntoView({ block: 'start' }));
  const box = section.locator('.showcase-media');
  await expect(box).toHaveAttribute('data-fit', 'contain');
  const canvas = box.locator('canvas.showcase-media__backdrop');
  // Imagem e GIF desenham no `load`; o vídeo, depois de tocar até 0,2 s (10% de 2 s).
  await expect(canvas).toHaveAttribute('data-drawn', 'true');
  return { box, canvas };
}

function expectNotPageGrey(color: Rgb, label: string) {
  const distance = Math.max(...color.map((channel) => Math.abs(channel - 242)));
  expect(distance, `${label}: ${color.join(',')} é o cinza da página`).toBeGreaterThan(40);
}

/** O cinza 128 do fixture, desfocado com `brightness(0.8)`: ~102. */
function expectBlurredGrey(color: Rgb, label: string) {
  for (const channel of color) {
    expect(Math.abs(channel - 102), `${label}: ${color.join(',')}`).toBeLessThanOrEqual(12);
  }
}

/** O rosa do vídeo (200, 80, 120) desfocado e escurecido: rosa, não preto nem cinza. */
function expectBlurredPink(color: Rgb, label: string) {
  const [r, g, b] = color;
  expect(r, `${label}: ${color.join(',')}`).toBeGreaterThan(120);
  expect(r - g, `${label}: ${color.join(',')}`).toBeGreaterThan(60);
  expect(r - b, `${label}: ${color.join(',')}`).toBeGreaterThan(25);
}

/** A mídia contida da seção `index`: o canvas desfocado atrás e a cor das faixas em volta. */
async function expectBackdrop(
  page: Page,
  index: number,
  {
    label,
    size,
    expectColor,
  }: { label: string; size: readonly number[]; expectColor: (color: Rgb, label: string) => void }
) {
  const { box, canvas } = await showSection(page, index);
  await expect(box, label).toHaveCSS('background-color', 'rgb(0, 0, 0)');
  // O canvas: 4× a miniatura de 32 px (altura proporcional à mídia), já desfocado (sem `filter` do
  // CSS, que seria refeito a cada quadro) e 80 px além da caixa. Sem `filter` no contexto 2D
  // (WebKit), o desfoque vai num `filter` fixo no estilo do canvas, de propósito.
  expect(await canvas.evaluate((el: HTMLCanvasElement) => [el.width, el.height]), label).toEqual(
    size
  );
  const baked = await page.evaluate(() => 'filter' in CanvasRenderingContext2D.prototype);
  await expect(canvas, label).toHaveCSS('filter', baked ? 'none' : 'blur(36px) saturate(1.1)');
  const [boxRect, canvasRect] = await Promise.all([box.boundingBox(), canvas.boundingBox()]);
  expect(canvasRect?.x, label).toBeCloseTo((boxRect?.x ?? 0) - 80, 0);
  expect(canvasRect?.width, label).toBeCloseTo((boxRect?.width ?? 0) + 160, 0);

  const colors = await colorsAt(page, await bandPoints(box));
  for (const [side, color] of colors.entries()) {
    expectNotPageGrey(color, `${label}, faixa ${side + 1}`);
    expectColor(color, `${label}, faixa ${side + 1}`);
  }
}

/**
 * Depois de o vídeo seguir tocando (e dar a volta no loop): cada canvas e cada mídia desenhados uma
 * vez só, nenhum canvas lido de volta e nenhuma mídia pedida duas vezes.
 */
async function expectDrawnOnceWithoutRefetch(page: Page, requests: Map<string, number>) {
  // A volta do loop, no próprio navegador e sem amostragem: a cada `timeupdate`, o tempo do vídeo
  // (2 s) passa de 1,2 s e depois cai abaixo do maior visto. O limite é o timeout do teste.
  await page.locator('.showcase-media__video').evaluate(
    (el: HTMLVideoElement) =>
      new Promise<void>((resolve) => {
        let latest = el.currentTime;
        const onTime = () => {
          if (latest > 1.2 && el.currentTime < latest - 0.5) {
            el.removeEventListener('timeupdate', onTime);
            resolve();
          }
          latest = Math.max(latest, el.currentTime);
        };
        el.addEventListener('timeupdate', onTime);
      })
  );
  await expect(page.locator('canvas.showcase-media__backdrop')).toHaveCount(3);
  for (const canvas of await page.locator('canvas.showcase-media__backdrop').all()) {
    await expect(canvas).toHaveAttribute('data-test-draws', '1');
  }
  // Cada mídia foi desenhada uma vez só (na miniatura).
  for (const media of await page.locator('.showcase-media :is(img, video)').all()) {
    await expect(media).toHaveAttribute('data-test-draws', '1');
  }
  expect(
    await page.evaluate(
      () => (window as unknown as { __backdropProbe: BackdropProbe }).__backdropProbe.reads
    )
  ).toBe(0);
  // A miniatura sai do elemento que já está na página: nenhuma mídia pedida duas vezes.
  expect(requests.size).toBeGreaterThanOrEqual(3);
  for (const [url, count] of requests) {
    expect(count, url).toBe(1);
  }
}

test.describe('Showcase contained media backdrop (#528)', () => {
  test.beforeEach(async ({ page }) => {
    await probeCanvas(page);
    await page.route(/\/showcase\/djs-gostosas-reel\.webm$/, (route) =>
      route.fulfill({ status: 200, contentType: 'video/webm', body: VIDEO })
    );
  });

  const runs = [
    { name: 'desktop 1920×950', viewport: DESKTOP, prefix: '' },
    { name: 'phone 390×844', viewport: PHONE, prefix: '' },
    { name: 'desktop 1920×950, /en', viewport: DESKTOP, prefix: '/en' },
  ];

  for (const { name, viewport, prefix } of runs) {
    test(`image, GIF and video stay whole over their own blurred copy (${name})`, async ({
      page,
    }) => {
      test.slow();
      const requests = countMediaRequests(page);
      await page.setViewportSize(viewport);
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto(`${prefix}/showcase/djs-gostosas`);

      const media = [
        { label: 'imagem', size: [128, 128], expectColor: expectBlurredGrey },
        { label: 'GIF', size: [128, 128], expectColor: expectBlurredGrey },
        { label: 'vídeo', size: [128, 80], expectColor: expectBlurredPink },
      ] as const;

      for (const [index, item] of media.entries()) {
        await expectBackdrop(page, index, item);
      }
      await expectDrawnOnceWithoutRefetch(page, requests);
    });
  }

  test('with animations, the contained media of the active section has the blurred copy', async ({
    page,
  }) => {
    await page.setViewportSize(DESKTOP);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto('/showcase/fylhas-do-dragao');
    await expect(page.locator('.showcase-layout')).toHaveAttribute('data-showcase-bound', 'true');

    const box = page.locator('.showcase-section--active .showcase-media');
    await expect(box).toHaveAttribute('data-fit', 'contain');
    await expect(box.locator('canvas.showcase-media__backdrop')).toHaveAttribute(
      'data-drawn',
      'true'
    );
    const colors = await colorsAt(page, await bandPoints(box));
    for (const [side, color] of colors.entries()) {
      expectNotPageGrey(color, `faixa ${side + 1}`);
      expectBlurredGrey(color, `faixa ${side + 1}`);
    }
  });

  test('on 1920×950 a 16:9 media (crop ~12%) covers the screen, without the backdrop', async ({
    page,
  }) => {
    await page.route(/\/showcase\/langart\.(png|webp|avif)$/, (route) =>
      route.fulfill({ status: 200, contentType: 'image/png', body: PNG_16x9 })
    );
    await page.setViewportSize(DESKTOP);
    await page.goto('/showcase/langart');
    const box = page.locator('.showcase-section--active .showcase-media');
    await expect(box).toHaveAttribute('data-fit', 'cover');
    // Cobrindo, nada muda: sem fundo próprio e o canvas fora da tela.
    await expect(box).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await expect(box.locator('canvas.showcase-media__backdrop')).toBeHidden();
    await expect(box.locator('img')).toHaveCSS('object-fit', 'cover');
  });

  test('text blocks of the case have no backdrop', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/showcase/a-leste');
    await expect(page.locator('.showcase-section--text').first()).toHaveCSS(
      'background-color',
      'rgb(243, 243, 243)'
    );
    await expect(page.locator('.showcase-section--text canvas')).toHaveCount(0);
  });
});
