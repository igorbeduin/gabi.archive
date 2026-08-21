/**
 * Continuous scroll-driven rotation for RotateOnScroll (slot composition).
 * Accumulates angle from |deltaY| while scrolling; idle leaves the last angle.
 */
import { gsap } from 'gsap';
import {
  SCROLL_OBSERVER_EVENTS,
  type ScrollObserverWheelDetail,
} from '../ScrollObserver/scroll-observer';
import {
  readRotateDirection,
  readRotatePivot,
  readRotateSpeed,
  rotationDeltaFromScroll,
} from './rotate-on-scroll-params';

export {
  ROTATE_ON_SCROLL_DEFAULTS,
  type RotateDirection,
  readRotateDirection,
  readRotatePivot,
  readRotateSpeed,
  resolveRotatePivot,
  rotationDeltaFromScroll,
} from './rotate-on-scroll-params';

/** Short follow tween so successive deltas feel continuous without lagging. */
const FOLLOW_DURATION_S = 0.08;

export type BindRotateOnScrollOptions = {
  prefersReducedMotion?: boolean;
};

/**
 * Prefer `#home-container` (Home already binds wheel → ScrollObserver events)
 * so rotate shares the same gesture as TiltOnScroll / chaveiro. Fall back to
 * the nearest `[data-scroll-observer]` for Storybook / embeds.
 */
export function resolveRotateOnScrollHost(target: HTMLElement): HTMLElement | null {
  const home = document.getElementById('home-container');
  if (home instanceof HTMLElement && home.contains(target)) {
    return home;
  }
  return target.closest<HTMLElement>('[data-scroll-observer]');
}

/**
 * Bind one `[data-rotate-on-scroll]` root to its scroll event host.
 * Returns dispose for View Transitions / re-init.
 */
export function bindRotateOnScroll(
  target: HTMLElement,
  options: BindRotateOnScrollOptions = {}
): () => void {
  const observer = resolveRotateOnScrollHost(target);
  if (!observer) {
    return () => undefined;
  }

  const prefersReduced =
    options.prefersReducedMotion ??
    (typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false);

  let currentRotation = 0;

  const applyRotation = (spinning: boolean) => {
    const transformOrigin = readRotatePivot(target);
    const tween = {
      rotation: currentRotation,
      transformOrigin,
    } as const;

    target.dataset.scrollRotate = spinning ? 'spinning' : 'idle';

    gsap.killTweensOf(target);
    if (prefersReduced || FOLLOW_DURATION_S === 0) {
      gsap.set(target, tween);
      return;
    }
    gsap.to(target, {
      ...tween,
      duration: FOLLOW_DURATION_S,
      ease: 'none',
      overwrite: true,
    });
  };

  const onScroll = (event: Event) => {
    const detail = (event as CustomEvent<ScrollObserverWheelDetail>).detail;
    const deltaY = detail?.deltaY ?? 0;
    const delta = rotationDeltaFromScroll(
      deltaY,
      readRotateSpeed(target),
      readRotateDirection(target)
    );
    if (delta === 0) {
      return;
    }
    currentRotation += delta;
    applyRotation(true);
  };

  const onIdle = () => {
    // Stop accumulating; keep the current angle (do not reset to 0°).
    target.dataset.scrollRotate = 'idle';
  };

  observer.addEventListener(SCROLL_OBSERVER_EVENTS.scroll, onScroll);
  observer.addEventListener(SCROLL_OBSERVER_EVENTS.idle, onIdle);

  applyRotation(false);

  return () => {
    observer.removeEventListener(SCROLL_OBSERVER_EVENTS.scroll, onScroll);
    observer.removeEventListener(SCROLL_OBSERVER_EVENTS.idle, onIdle);
    gsap.killTweensOf(target);
    gsap.set(target, { clearProps: 'transform' });
    target.removeAttribute('data-scroll-rotate');
  };
}

/**
 * Bind every `[data-rotate-on-scroll]` under `root` that has a resolvable scroll host.
 */
export function initRotateOnScroll(root: ParentNode = document): () => void {
  const targets = root.querySelectorAll<HTMLElement>('[data-rotate-on-scroll]');
  const disposers: Array<() => void> = [];

  for (const target of targets) {
    if (target.dataset.rotateBound === 'true') {
      continue;
    }
    if (!resolveRotateOnScrollHost(target)) {
      continue;
    }
    target.dataset.rotateBound = 'true';
    const dispose = bindRotateOnScroll(target);
    disposers.push(() => {
      dispose();
      target.removeAttribute('data-rotate-bound');
    });
  }

  return () => {
    for (const dispose of disposers) {
      dispose();
    }
  };
}
