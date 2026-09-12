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

/**
 * GSAP owns the fade (ADR 003), so native `transitionend` never fires.
 * After fade-out we notify sibling titles: synthetic transitionend (opacity)
 * plus `video-fade-out-complete`.
 */
export function dispatchHoverBackgroundGone(el: HTMLElement): void {
  try {
    el.dispatchEvent(
      new TransitionEvent('transitionend', {
        propertyName: 'opacity',
        bubbles: false,
      })
    );
  } catch {
    // Some engines reject a synthetic TransitionEvent; the CustomEvent covers that.
  }
  window.dispatchEvent(new CustomEvent('video-fade-out-complete'));
}
