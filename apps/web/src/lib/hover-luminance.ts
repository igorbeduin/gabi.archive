/**
 * Classify whether directory hover media is dark *behind the voltar control*.
 *
 * Whole-image average is the wrong signal: Langart is black in the top-right
 * (where voltar sits) but brighter elsewhere. We map the control's viewport
 * rect through `object-fit: cover` (same as `.global-bg-video`) and compare
 * WCAG contrast of dark vs light text against that sample.
 */

import {
  hoverSrcCandidates,
  matchesHoverImageSrc,
  rememberHoverCorsFallback,
} from './hover-background-media';

const SAMPLE_SIZE = 16;
const REGION_PAD_PX = 8;

const cache = new Map<string, boolean>();

/** sRGB 8-bit channel → linear light (WCAG 2). */
export function srgbToLinear(channel: number): number {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(r: number, g: number, b: number): number {
  return 0.2126 * srgbToLinear(r) + 0.7152 * srgbToLinear(g) + 0.0722 * srgbToLinear(b);
}

export function contrastRatio(l1: number, l2: number): number {
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

/** `$color-text-dark` / `$color-text-light` in `_variables.scss`. */
export const DARK_TEXT_LUMINANCE = relativeLuminance(0x1a, 0x1a, 0x1a);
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

  return {
    sx: Math.max(0, sx),
    sy: Math.max(0, sy),
    sw: Math.max(1, sw),
    sh: Math.max(1, sh),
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

function loadOne(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`hover-luminance: failed to load ${url}`));
    img.src = url;
  });
}

async function loadImage(src: string): Promise<HTMLImageElement> {
  const candidates = hoverSrcCandidates(src);
  let lastError: unknown;
  for (let index = 0; index < candidates.length; index += 1) {
    const url = candidates[index];
    if (!url) {
      continue;
    }
    try {
      return await loadOne(url);
    } catch (error) {
      lastError = error;
      if (index === 0 && candidates.length > 1) {
        rememberHoverCorsFallback(src);
      }
    }
  }

  // Content media lives only in R2 (#48): no local /images/ fallback.
  throw lastError instanceof Error
    ? lastError
    : new Error(`hover-luminance: failed to load ${src}`);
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

export function sampleCoverLuminance(
  img: Pick<HTMLImageElement, 'naturalWidth' | 'naturalHeight'>,
  pixels: { draw: (sx: number, sy: number, sw: number, sh: number) => Uint8ClampedArray | null },
  options: HoverLuminanceOptions
): number {
  const region = resolveSampleRegion(options.viewWidth, options.viewHeight, options.region);
  const { sx, sy, sw, sh } = coverSourceRect(
    img.naturalWidth,
    img.naturalHeight,
    options.viewWidth,
    options.viewHeight,
    region.x,
    region.y,
    region.w,
    region.h
  );
  const data = pixels.draw(sx, sy, sw, sh);
  if (!data) {
    return 1;
  }
  return averageRelativeLuminance(data);
}

function canvasSampler(img: HTMLImageElement): {
  draw: (sx: number, sy: number, sw: number, sh: number) => Uint8ClampedArray | null;
} {
  return {
    draw(sx, sy, sw, sh) {
      const canvas = document.createElement('canvas');
      canvas.width = SAMPLE_SIZE;
      canvas.height = SAMPLE_SIZE;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) {
        return null;
      }
      try {
        ctx.drawImage(img, sx, sy, sw, sh, 0, 0, SAMPLE_SIZE, SAMPLE_SIZE);
        return ctx.getImageData(0, 0, SAMPLE_SIZE, SAMPLE_SIZE).data;
      } catch {
        // Tainted canvas (cross-origin CDN without CORS) — keep dark text.
        return null;
      }
    },
  };
}

/**
 * True when voltar should switch to light text (`return-button--on-dark`).
 */
export async function isHoverBackgroundDark(
  src: string,
  options: HoverLuminanceOptions
): Promise<boolean> {
  const key = cacheKey(src, options);
  const cached = cache.get(key);
  if (cached !== undefined) {
    return cached;
  }

  try {
    const img = existingHoverImage(src) ?? (await loadImage(src));
    const luma = sampleCoverLuminance(img, canvasSampler(img), options);
    const dark = prefersLightText(luma);
    cache.set(key, dark);
    return dark;
  } catch {
    return false;
  }
}

/** Test helper. */
export function resetHoverLuminanceCache(): void {
  cache.clear();
}
