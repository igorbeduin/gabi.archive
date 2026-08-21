/**
 * Scroll-driven rotation for StarredLabel (Home DESIGNER / ARTISTA).
 * Same ScrollObserver plumbing as StarKeychain, with smaller defaults
 * and a center pivot instead of top-ring hang.
 */
import { gsap } from 'gsap';
import { SCROLL_OBSERVER_EVENTS } from '../ScrollObserver/scroll-observer';
import {
  readScrollAngle,
  readScrollPivot,
  readScrollSpeed,
  readScrollTiltFade,
  readScrollTiltInvert,
} from './starred-label-scroll-params';

export {
  readScrollAngle,
  readScrollPivot,
  readScrollSpeed,
  readScrollTiltFade,
  readScrollTiltInvert,
  resolveScrollPivot,
  STARRED_LABEL_SCROLL_DEFAULTS,
} from './starred-label-scroll-params';

/** GSAP / CSS custom property: 0 at rest, 1 while tilted (drives opacity fade). */
const TILT_AMOUNT_VAR = '--starred-label-tilt';

export type BindStarredLabelScrollOptions = {
  prefersReducedMotion?: boolean;
};

/**
 * Prefer `#home-container` (Home already binds wheel → ScrollObserver events)
 * so tilt shares the same gesture as the chaveiro / debug HUD and does not
 * depend on a nested `display: contents` observer host. Fall back to the
 * nearest `[data-scroll-observer]` for Storybook / embeds.
 */
export function resolveStarredLabelScrollHost(label: HTMLElement): HTMLElement | null {
  const home = document.getElementById('home-container');
  if (home instanceof HTMLElement && home.contains(label)) {
    return home;
  }
  return label.closest<HTMLElement>('[data-scroll-observer]');
}

/**
 * Bind one `[data-starred-label]` root to its scroll event host.
 * Returns dispose for View Transitions / re-init.
 */
export function bindStarredLabelScrollRotation(
  label: HTMLElement,
  options: BindStarredLabelScrollOptions = {}
): () => void {
  const observer = resolveStarredLabelScrollHost(label);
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
    const angle = readScrollAngle(label);
    const speed = readScrollSpeed(label);
    const transformOrigin = readScrollPivot(label);
    const fade = readScrollTiltFade(label);
    const invert = readScrollTiltInvert(label);
    const signed = up ? angle : down ? -angle : 0;
    const rotation = invert ? -signed : signed;
    const tiltAmount = up || down ? 1 : 0;
    // Keep intensity on the element so CSS can scale opacity.
    label.style.setProperty('--starred-label-fade', String(fade));
    const tween = {
      rotation,
      transformOrigin,
      [TILT_AMOUNT_VAR]: tiltAmount,
    } as const;

    label.dataset.scrollTilt = up ? 'up' : down ? 'down' : 'idle';

    gsap.killTweensOf(label);
    if (prefersReduced || speed === 0) {
      gsap.set(label, tween);
      return;
    }
    gsap.to(label, {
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
    gsap.killTweensOf(label);
    gsap.set(label, { clearProps: 'transform', [TILT_AMOUNT_VAR]: 0 });
    label.style.removeProperty('--starred-label-fade');
    label.removeAttribute('data-scroll-tilt');
  };
}

/**
 * Bind every `[data-starred-label]` under `root` that has a resolvable scroll host.
 */
export function initStarredLabelScrollRotations(root: ParentNode = document): () => void {
  const labels = root.querySelectorAll<HTMLElement>('[data-starred-label]');
  const disposers: Array<() => void> = [];

  for (const label of labels) {
    if (label.dataset.scrollRotationBound === 'true') {
      continue;
    }
    if (!resolveStarredLabelScrollHost(label)) {
      continue;
    }
    label.dataset.scrollRotationBound = 'true';
    const dispose = bindStarredLabelScrollRotation(label);
    disposers.push(() => {
      dispose();
      label.removeAttribute('data-scroll-rotation-bound');
    });
  }

  return () => {
    for (const dispose of disposers) {
      dispose();
    }
  };
}
