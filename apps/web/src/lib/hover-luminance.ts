/**
 * Classify whether directory hover media is dark *behind each corner control*
 * (voltar, casinha, idioma, música; one region per control since #757).
 *
 * Whole-image average is the wrong signal: Langart is black in the top-right
 * (where the controls sit on desktop) but brighter elsewhere. We map each
 * control's viewport rect through `object-fit: cover` (same as
 * `.global-bg-video`) and compare WCAG contrast of dark vs light text against
 * that sample.
 *
 * Desempenho (#656): `drawImage` de um `<img>` obriga o navegador a decodificar
 * a imagem inteira no thread principal (`Decode LazyPixelRef`, até 933 ms na
 * medição da #649). Por isso a amostra vem de um `ImageBitmap` feito do arquivo
 * (`fetch` do cache + `createImageBitmap(blob)`), que o navegador decodifica
 * fora do thread principal. Sem essas APIs, ou se o caminho falhar ou passar do
 * prazo, cai no `drawImage` síncrono de antes, mais lento.
 *
 * O bitmap é a imagem inteira, já na orientação do EXIF, e o recorte é feito no
 * `drawImage`: o Chromium aplica o recorte do `createImageBitmap(blob, sx, …)`
 * antes da rotação do EXIF, e numa foto girada ele pegaria outra região.
 *
 * Os dois caminhos não dão pixels idênticos: os decodificadores podem diferir em
 * alguns níveis de 8 bits (no webp, por exemplo), o que só muda a classificação
 * de uma amostra muito perto do limiar. Numa mídia animada (GIF ou WebP
 * animado), o `createImageBitmap(blob)` amostra o 1º quadro, e o
 * `drawImage(<img>)` de antes amostrava o quadro atual.
 */

import {
  contrastRatio,
  getMediaBaseUrl,
  hexLuminance,
  relativeLuminance,
  SITE_COLOR_INK,
  srgbToLinear,
} from '@gabi/catalog';
import { loadCorsImage } from './cors-image';
import { matchesHoverImageSrc } from './hover-background-media';

const SAMPLE_SIZE = 16;
const REGION_PAD_PX = 8;
/**
 * Prazo do `fetch` da amostra. Ele quase sempre sai do cache; se o cache falhar
 * e o R2 estiver lento, a amostra cai no `drawImage` em vez de esperar o
 * download (e segurar os hovers seguintes da mesma mídia).
 */
export const SAMPLE_FETCH_TIMEOUT_MS = 1500;

const cache = new Map<string, boolean>();
/** Amostras em andamento: hovers rápidos na mesma mídia não decodificam duas vezes. */
const pending = new Map<string, Promise<boolean[]>>();
/** Sobe a cada reset: uma amostra em voo de antes do reset não grava no cache. */
let generation = 0;

// A conta do WCAG mora no `@gabi/catalog` (#748): o admin a usa nas cores do menu.
export { contrastRatio, relativeLuminance, srgbToLinear };

/** `$color-text-dark` / `$color-text-light` in `_variables.scss`. */
export const DARK_TEXT_LUMINANCE = hexLuminance(SITE_COLOR_INK);
export const LIGHT_TEXT_LUMINANCE = relativeLuminance(0xf5, 0xf5, 0xf0);

export function prefersLightText(backgroundLuminance: number): boolean {
  return (
    contrastRatio(backgroundLuminance, LIGHT_TEXT_LUMINANCE) >
    contrastRatio(backgroundLuminance, DARK_TEXT_LUMINANCE)
  );
}

export function averageRelativeLuminance(data: Uint8ClampedArray): number {
  const pixels = data.length / 4;
  if (pixels <= 0) {
    return 1;
  }
  let sum = 0;
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    if (r === undefined || g === undefined || b === undefined) {
      continue;
    }
    sum += relativeLuminance(r, g, b);
  }
  return sum / pixels;
}

export type CoverSourceRect = {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
};

/**
 * Viewport rectangle → source pixels under `object-fit: cover` / `object-position: center`.
 */
export function coverSourceRect(
  imageWidth: number,
  imageHeight: number,
  viewWidth: number,
  viewHeight: number,
  viewX: number,
  viewY: number,
  viewRectWidth: number,
  viewRectHeight: number
): CoverSourceRect {
  if (imageWidth <= 0 || imageHeight <= 0 || viewWidth <= 0 || viewHeight <= 0) {
    return { sx: 0, sy: 0, sw: Math.max(1, imageWidth), sh: Math.max(1, imageHeight) };
  }

  const scale = Math.max(viewWidth / imageWidth, viewHeight / imageHeight);
  const offsetX = (imageWidth * scale - viewWidth) / 2;
  const offsetY = (imageHeight * scale - viewHeight) / 2;

  let sx = (viewX + offsetX) / scale;
  let sy = (viewY + offsetY) / scale;
  let sw = viewRectWidth / scale;
  let sh = viewRectHeight / scale;

  if (sx < 0) {
    sw += sx;
    sx = 0;
  }
  if (sy < 0) {
    sh += sy;
    sy = 0;
  }
  if (sx + sw > imageWidth) {
    sw = imageWidth - sx;
  }
  if (sy + sh > imageHeight) {
    sh = imageHeight - sy;
  }

  // Mínimo de 1 px de origem, sem sair da imagem (#757): numa mídia pequena (o PNG 8×8 dos E2E), a
  // região de um controle encostado na borda vira menos de 1 px de origem, e o mínimo de 1 px a
  // empurrava para fora; o `drawImage` desenhava transparente (luminância 0, "escuro").
  const w = Math.min(imageWidth, Math.max(1, sw));
  const h = Math.min(imageHeight, Math.max(1, sh));
  return {
    sx: Math.min(Math.max(0, sx), imageWidth - w),
    sy: Math.min(Math.max(0, sy), imageHeight - h),
    sw: w,
    sh: h,
  };
}

export type HoverLuminanceOptions = {
  viewWidth: number;
  viewHeight: number;
  region?: Pick<DOMRect, 'x' | 'y' | 'width' | 'height'> | null;
};

function quantize(n: number): number {
  return Math.round(n / 8) * 8;
}

function cacheKey(src: string, options: HoverLuminanceOptions): string {
  const { viewWidth, viewHeight, region } = options;
  if (!region || region.width <= 0 || region.height <= 0) {
    return `${src}@${quantize(viewWidth)}x${quantize(viewHeight)}:tr`;
  }
  return [
    src,
    quantize(viewWidth),
    quantize(viewHeight),
    quantize(region.x),
    quantize(region.y),
    quantize(region.width),
    quantize(region.height),
  ].join(':');
}

export function resolveSampleRegion(
  viewWidth: number,
  viewHeight: number,
  region?: HoverLuminanceOptions['region']
): { x: number; y: number; w: number; h: number } {
  if (region && region.width > 0 && region.height > 0) {
    return {
      x: Math.max(0, region.x - REGION_PAD_PX),
      y: Math.max(0, region.y - REGION_PAD_PX),
      w: region.width + REGION_PAD_PX * 2,
      h: region.height + REGION_PAD_PX * 2,
    };
  }
  const w = Math.max(48, viewWidth * 0.12);
  const h = Math.max(32, viewHeight * 0.1);
  return { x: Math.max(0, viewWidth - w), y: 0, w, h };
}

function existingHoverImage(src: string): HTMLImageElement | null {
  if (typeof document === 'undefined') {
    return null;
  }
  const el = document.getElementById('global-bg-video');
  if (!(el instanceof HTMLImageElement) || !el.complete || el.naturalWidth === 0) {
    return null;
  }
  try {
    if (
      matchesHoverImageSrc(el.src, src, window.location.origin) ||
      el.getAttribute('src') === src
    ) {
      return el;
    }
  } catch {
    return null;
  }
  return null;
}

/** Pixels da mídia (coordenadas da imagem inteira) que ficam atrás dos controles. */
export function sampleSourceRect(
  img: Pick<HTMLImageElement, 'naturalWidth' | 'naturalHeight'>,
  options: HoverLuminanceOptions
): CoverSourceRect {
  const region = resolveSampleRegion(options.viewWidth, options.viewHeight, options.region);
  return coverSourceRect(
    img.naturalWidth,
    img.naturalHeight,
    options.viewWidth,
    options.viewHeight,
    region.x,
    region.y,
    region.w,
    region.h
  );
}

export function sampleCoverLuminance(
  img: Pick<HTMLImageElement, 'naturalWidth' | 'naturalHeight'>,
  pixels: { draw: (sx: number, sy: number, sw: number, sh: number) => Uint8ClampedArray | null },
  options: HoverLuminanceOptions
): number {
  const { sx, sy, sw, sh } = sampleSourceRect(img, options);
  const data = pixels.draw(sx, sy, sw, sh);
  if (!data) {
    return 1;
  }
  return averageRelativeLuminance(data);
}

/**
 * Retrato da mídia tirado antes de qualquer `await`: o `#global-bg-video` é
 * vivo e compartilhado, e pode trocar de mídia no meio da amostra.
 */
type MediaSnapshot = { url: string; naturalWidth: number; naturalHeight: number };

function snapshotOf(img: HTMLImageElement): MediaSnapshot {
  return {
    url: img.currentSrc || img.src,
    naturalWidth: img.naturalWidth,
    naturalHeight: img.naturalHeight,
  };
}

/** O elemento ainda mostra a mesma mídia do retrato, já carregada. */
function stillShows(img: HTMLImageElement, media: MediaSnapshot): boolean {
  return (
    img.complete &&
    (img.currentSrc || img.src) === media.url &&
    img.naturalWidth === media.naturalWidth &&
    img.naturalHeight === media.naturalHeight
  );
}

/** `AbortSignal.timeout`, ou o equivalente com `AbortController` onde ele não existe. */
function timeoutSignal(ms: number): { signal: AbortSignal; done: () => void } {
  if (typeof AbortSignal.timeout === 'function') {
    return { signal: AbortSignal.timeout(ms), done: () => {} };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  return { signal: controller.signal, done: () => clearTimeout(timer) };
}

/**
 * A mídia inteira, na orientação do EXIF, decodificada fora do thread
 * principal. `null` quando o navegador não tem as APIs, o caminho falha (CORS,
 * rede, prazo, formato) ou o bitmap não tem as dimensões do retrato: quem chama
 * usa o `drawImage` síncrono.
 */
async function decodeMediaBitmap(media: MediaSnapshot): Promise<ImageBitmap | null> {
  if (typeof createImageBitmap !== 'function' || typeof fetch !== 'function') {
    return null;
  }
  const { url } = media;
  if (!url) {
    return null;
  }
  // Criado dentro do `try`: se o navegador não tiver as APIs do prazo, o erro
  // cai no `catch` e a amostra vai para o `drawImage`.
  let deadline: ReturnType<typeof timeoutSignal> | undefined;
  try {
    deadline = timeoutSignal(SAMPLE_FETCH_TIMEOUT_MS);
    // Só a base de mídia do site (o R2): nenhum outro host recebe o `fetch`.
    if (new URL(url).origin !== new URL(getMediaBaseUrl()).origin) {
      return null;
    }
    // Mesmo modo do `crossOrigin="anonymous"` do `<img>`: a resposta sai do cache HTTP.
    const response = await fetch(url, {
      mode: 'cors',
      credentials: 'same-origin',
      cache: 'force-cache',
      signal: deadline.signal,
    });
    if (!response.ok) {
      return null;
    }
    const blob = await response.blob();
    const bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' });
    if (bitmap.width !== media.naturalWidth || bitmap.height !== media.naturalHeight) {
      // Eixos trocados (EXIF Orientation 5 a 8 aplicado de um jeito no bitmap e de
      // outro no `<img>`) ou outro arquivo: a região não bateria. A conferência não
      // pega rotação de 180°, espelhamento nem imagem quadrada, em que as dimensões
      // são as mesmas.
      bitmap.close();
      return null;
    }
    return bitmap;
  } catch {
    return null;
  } finally {
    deadline?.done();
  }
}

/**
 * Desenha a área amostrada de `source` (a mídia inteira) num canvas 16×16. Um canvas por sampler,
 * limpo a cada região: as regiões dos controles (#757) não criam um canvas cada.
 */
function canvasSampler(source: CanvasImageSource): {
  draw: (sx: number, sy: number, sw: number, sh: number) => Uint8ClampedArray | null;
} {
  let ctx: CanvasRenderingContext2D | null | undefined;
  return {
    draw(sx, sy, sw, sh) {
      if (ctx === undefined) {
        const canvas = document.createElement('canvas');
        canvas.width = SAMPLE_SIZE;
        canvas.height = SAMPLE_SIZE;
        ctx = canvas.getContext('2d', { willReadFrequently: true });
      }
      if (!ctx) {
        return null;
      }
      try {
        ctx.clearRect(0, 0, SAMPLE_SIZE, SAMPLE_SIZE);
        ctx.drawImage(source, sx, sy, sw, sh, 0, 0, SAMPLE_SIZE, SAMPLE_SIZE);
        return ctx.getImageData(0, 0, SAMPLE_SIZE, SAMPLE_SIZE).data;
      } catch {
        // Tainted canvas (cross-origin CDN without CORS) — keep dark text.
        return null;
      }
    },
  };
}

/**
 * Atalho de uma região só para `areHoverRegionsDark`: true quando o controle
 * daquela região deve trocar para o texto claro (`data-hover-bg="dark"`).
 */
export async function isHoverBackgroundDark(
  src: string,
  options: HoverLuminanceOptions
): Promise<boolean> {
  const { viewWidth, viewHeight, region } = options;
  const [dark] = await areHoverRegionsDark(src, {
    viewWidth,
    viewHeight,
    regions: [region ?? null],
  });
  return dark ?? false;
}

export type HoverRegionsOptions = {
  viewWidth: number;
  viewHeight: number;
  regions: readonly HoverLuminanceOptions['region'][];
};

/**
 * Uma resposta por região, com uma decodificação só da mídia (#757): cada controle do canto tem a
 * sua amostra, porque no celular a fileira cobre um terço da largura e passa por cima de fundos
 * diferentes (o creme e o preto da Langart).
 */
export async function areHoverRegionsDark(
  src: string,
  options: HoverRegionsOptions
): Promise<boolean[]> {
  const { viewWidth, viewHeight } = options;
  const each = options.regions.map((region) => ({ viewWidth, viewHeight, region }));
  const keys = each.map((o) => cacheKey(src, o));
  const cached = keys.map((key) => cache.get(key));
  if (cached.every((dark): dark is boolean => dark !== undefined)) {
    return cached;
  }
  const pendingKey = keys.join('|');
  const inFlight = pending.get(pendingKey);
  if (inFlight) {
    return inFlight;
  }

  // Nunca rejeita: quem pega a amostra em andamento também recebe `false` na falha.
  const startedAt = generation;
  const sample: Promise<boolean[]> = sampleHoverBackground(src, each)
    .then((darks) => {
      if (startedAt === generation) {
        darks.forEach((dark, index) => {
          const key = keys[index];
          if (key !== undefined) {
            cache.set(key, dark);
          }
        });
      }
      return darks;
    })
    .catch(() => each.map(() => false))
    .finally(() => {
      // Depois de um reset, a chave pode ter uma amostra mais nova: não é esta que sai.
      if (pending.get(pendingKey) === sample) {
        pending.delete(pendingKey);
      }
    });
  pending.set(pendingKey, sample);
  return sample;
}

async function sampleHoverBackground(
  src: string,
  each: readonly HoverLuminanceOptions[]
): Promise<boolean[]> {
  const img = existingHoverImage(src) ?? (await loadCorsImage(src));
  // Retrato antes do `await`: o retângulo sai das dimensões dele, mesmo que o
  // fundo troque de mídia durante o `fetch` e a decodificação.
  const media = snapshotOf(img);
  const bitmap = await decodeMediaBitmap(media);
  if (bitmap) {
    try {
      const sampler = canvasSampler(bitmap);
      return each.map((o) => prefersLightText(sampleCoverLuminance(media, sampler, o)));
    } finally {
      bitmap.close();
    }
  }
  // Fallback síncrono. Se o fundo já mostra outra mídia, desenha a cópia própria
  // desta `src` (a do `loadCorsImage` nunca troca de `src`), e o retângulo sai das
  // dimensões dela no mesmo instante do desenho.
  const source = stillShows(img, media) ? img : await loadCorsImage(src);
  const sampler = canvasSampler(source);
  return each.map((o) => prefersLightText(sampleCoverLuminance(source, sampler, o)));
}

/** Test helper. */
export function resetHoverLuminanceCache(): void {
  generation += 1;
  cache.clear();
  pending.clear();
}
