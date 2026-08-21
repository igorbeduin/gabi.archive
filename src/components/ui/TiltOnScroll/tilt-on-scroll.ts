/**
 * Scroll-driven rotation for TiltOnScroll (slot composition).
 * Same ScrollObserver plumbing as StarKeychain, with smaller defaults
 * and a center pivot instead of top-ring hang.
 */
import { gsap } from 'gsap';
import { SCROLL_OBSERVER_EVENTS } from '../ScrollObserver/scroll-observer';
import {
  readTiltAngle,
  readTiltFade,
  readTiltInvert,
  readTiltPivot,
  readTiltSpeed,
} from './tilt-on-scroll-params';

export {
  readTiltAngle,
  readTiltFade,
  readTiltInvert,
  readTiltPivot,
  readTiltSpeed,
  resolveTiltPivot,
  normalizeTiltFade,
  TILT_ON_SCROLL_DEFAULTS,
} from './tilt-on-scroll-params';

/** GSAP / CSS custom property: 0 at rest, 1 while tilted (drives opacity fade). */
const TILT_AMOUNT_VAR = '--tilt-on-scroll-tilt';

export type BindTiltOnScrollOptions = {
  prefersReducedMotion?: boolean;
};

/**
 * Prefer `#home-container` (Home already binds wheel → ScrollObserver events)
 * so tilt shares the same gesture as the chaveiro / debug HUD and does not
 * depend on a nested `display: contents` observer host. Fall back to the
 * nearest `[data-scroll-observer]` for Storybook / embeds.
 */
export function resolveTiltOnScrollHost(target: HTMLElement): HTMLElement | null {
  const home = document.getElementById('home-container');
  if (home instanceof HTMLElement && home.contains(target)) {
    return home;
  }
  return target.closest<HTMLElement>('[data-scroll-observer]');
}

/**
 * Bind one `[data-tilt-on-scroll]` root to its scroll event host.
 * Returns dispose for View Transitions / re-init.
 */
export function bindTiltOnScroll(
  target: HTMLElement,
  options: BindTiltOnScrollOptions = {}
): () => void {
  const observer = resolveTiltOnScrollHost(target);
  if (!observer) {
    return () => undefined;
  }

  const prefersReduced =
    options.prefersReducedMotion ??
    (typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false);

  let isUp = false;
  let isDown = false;

  const syncRotation = (up: boolean, down: boolean) => {
    const angle = readTiltAngle(target);
    const speed = readTiltSpeed(target);
    const transformOrigin = readTiltPivot(target);
    const fade = readTiltFade(target);
    const invert = readTiltInvert(target);
    const signed = up ? angle : down ? -angle : 0;
    const rotation = invert ? -signed : signed;
    const tiltAmount = up || down ? 1 : 0;
    // Keep intensity on the element so CSS can scale opacity.
    target.style.setProperty('--tilt-on-scroll-fade', String(fade));
    const tween = {
      rotation,
      transformOrigin,
      [TILT_AMOUNT_VAR]: tiltAmount,
    } as const;

    target.dataset.scrollTilt = up ? 'up' : down ? 'down' : 'idle';

    gsap.killTweensOf(target);
    if (prefersReduced || speed === 0) {
      gsap.set(target, tween);
      return;
    }
    gsap.to(target, {
      ...tween,
      duration: speed,
      ease: 'power2.out',
      overwrite: true,
    });
  };

  const setDirection = (up: boolean, down: boolean) => {
    const changed = up !== isUp || down !== isDown;
    isUp = up;
    isDown = down;
    if (changed) {
      syncRotation(up, down);
    }
  };

  const onScrollUp = () => setDirection(true, false);
  const onScrollDown = () => setDirection(false, true);
  const onIdle = () => setDirection(false, false);

  observer.addEventListener(SCROLL_OBSERVER_EVENTS.up, onScrollUp);
  observer.addEventListener(SCROLL_OBSERVER_EVENTS.down, onScrollDown);
  observer.addEventListener(SCROLL_OBSERVER_EVENTS.idle, onIdle);

  syncRotation(false, false);

  return () => {
    observer.removeEventListener(SCROLL_OBSERVER_EVENTS.up, onScrollUp);
    observer.removeEventListener(SCROLL_OBSERVER_EVENTS.down, onScrollDown);
    observer.removeEventListener(SCROLL_OBSERVER_EVENTS.idle, onIdle);
    gsap.killTweensOf(target);
    gsap.set(target, { clearProps: 'transform', [TILT_AMOUNT_VAR]: 0 });
    target.style.removeProperty('--tilt-on-scroll-fade');
    target.removeAttribute('data-scroll-tilt');
  };
}

/**
 * Bind every `[data-tilt-on-scroll]` under `root` that has a resolvable scroll host.
 */
export function initTiltOnScroll(root: ParentNode = document): () => void {
  const targets = root.querySelectorAll<HTMLElement>('[data-tilt-on-scroll]');
  const disposers: Array<() => void> = [];

  for (const target of targets) {
    if (target.dataset.tiltBound === 'true') {
      continue;
    }
    if (!resolveTiltOnScrollHost(target)) {
      continue;
    }
    target.dataset.tiltBound = 'true';
    const dispose = bindTiltOnScroll(target);
    disposers.push(() => {
      dispose();
      target.removeAttribute('data-tilt-bound');
    });
  }

  return () => {
    for (const dispose of disposers) {
      dispose();
    }
  };
}
