/**
 * Decode-then-reveal helpers for the persist hover player (issue #14 / ADR 003).
 *
 * The Astro island owns GSAP and DOM listeners; this module is the part that
 * must stay testable: never treat a blank <img> as ready, and tell callers to
 * abort (so they can dispatch `video-fade-out-complete`) when decode fails.
 */

export type HoverPlayState = {
  currentSrc: string;
  isVisible: boolean;
};

export type HoverPlayDecision = 'reveal' | 'abort' | 'stale';

export type DecodableImage = {
  decode?: () => Promise<void>;
  complete: boolean;
  naturalWidth: number;
  addEventListener: HTMLImageElement['addEventListener'];
  removeEventListener: HTMLImageElement['removeEventListener'];
};

export function waitUntilDecoded(img: DecodableImage): Promise<void> {
  if (typeof img.decode === 'function') {
    return img.decode();
  }

  if (img.complete) {
    if (img.naturalWidth === 0) {
      return Promise.reject(new Error('image failed to decode'));
    }
    return Promise.resolve();
  }

  return new Promise((resolve, reject) => {
    const onLoad = () => {
      cleanup();
      resolve();
    };
    const onError = () => {
      cleanup();
      reject(new Error('image failed to load'));
    };
    const cleanup = () => {
      img.removeEventListener('load', onLoad);
      img.removeEventListener('error', onError);
    };
    img.addEventListener('load', onLoad);
    img.addEventListener('error', onError);
  });
}

/**
 * After decode, decide whether the player may fade in.
 * `abort` means the caller must hide, clear src, and dispatch fade-out-complete.
 * `stale` means a newer play/stop won the race — do not abort that newer request.
 */
export async function resolveHoverPlay(
  img: DecodableImage,
  requestedSrc: string,
  getState: () => HoverPlayState
): Promise<HoverPlayDecision> {
  try {
    await waitUntilDecoded(img);
  } catch {
    return 'abort';
  }

  const state = getState();
  if (state.currentSrc !== requestedSrc || !state.isVisible) {
    return 'stale';
  }

  if (img.naturalWidth === 0) {
    return 'abort';
  }

  return 'reveal';
}

export function shouldAbortFailedLoad(currentSrc: string, requestedSrc: string): boolean {
  return currentSrc === requestedSrc;
}

const CORS_CACHE_KEY = 'cors=1';
const corsFallbackSrcs = new Set<string>();

/**
 * Immutable responses cached by a no-CORS preload lack
 * `Access-Control-Allow-Origin`. The hover `<img crossorigin>` then fails
 * without a network retry. A stable query misses that cache entry.
 */
export function hoverCorsFallbackSrc(src: string): string {
  if (src.includes(CORS_CACHE_KEY)) {
    return src;
  }
  const hashIndex = src.indexOf('#');
  const hash = hashIndex === -1 ? '' : src.slice(hashIndex);
  const withoutHash = hashIndex === -1 ? src : src.slice(0, hashIndex);
  const joiner = withoutHash.includes('?') ? '&' : '?';
  return `${withoutHash}${joiner}${CORS_CACHE_KEY}${hash}`;
}

export function rememberHoverCorsFallback(src: string): void {
  if (hoverCorsFallbackSrc(src) !== src) {
    corsFallbackSrcs.add(src);
  }
}

/** Primary URL first, unless this session already saw it fail the CORS check. */
export function hoverSrcCandidates(src: string): string[] {
  const fallback = hoverCorsFallbackSrc(src);
  if (fallback === src) {
    return [src];
  }
  if (corsFallbackSrcs.has(src)) {
    return [fallback];
  }
  return [src, fallback];
}

export function matchesHoverImageSrc(
  elSrc: string,
  requested: string,
  origin = 'http://localhost'
): boolean {
  return [requested, hoverCorsFallbackSrc(requested)].some((candidate) => {
    if (elSrc === candidate) {
      return true;
    }
    try {
      return elSrc === new URL(candidate, origin).href;
    } catch {
      return false;
    }
  });
}

/** Test helper. */
export function resetHoverCorsFallback(): void {
  corsFallbackSrcs.clear();
}

/**
 * Entrada e saída do fundo do hover (GSAP, ADR 003). A saída é mais curta e
 * desacelera no fim (#527, decisão do dono de 18/11/2026): depois dos 80 ms de
 * `HOVER_DEBOUNCE_MS`, o fundo some em 0,2 s. Com `prefers-reduced-motion`, o
 * player usa duração 0 nos dois sentidos.
 */
export const HOVER_BG_FADE_IN = { duration: 0.3, ease: 'power2.out' } as const;
export const HOVER_BG_FADE_OUT = { duration: 0.2, ease: 'power2.out' } as const;

/**
 * O GSAP é dono do fade (ADR 003), então não há `transitionend` nativo. No fim
 * da saída do fundo, `video-fade-out-complete` avisa as listagens, que tiram o
 * halo dos títulos (`has-bg`, #527).
 */
export function dispatchHoverBackgroundGone(): void {
  window.dispatchEvent(new CustomEvent('video-fade-out-complete'));
}
