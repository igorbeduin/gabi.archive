/**
 * Pure helpers for RotateOnScroll props / data attributes.
 * Kept free of GSAP so Astro frontmatter can import safely during SSR.
 */
import { resolveTiltPivot } from '../TiltOnScroll/tilt-on-scroll-params';

export type RotateDirection = 'clockwise' | 'counterclockwise';

/** Defaults for continuous scroll-driven spin. */
export const ROTATE_ON_SCROLL_DEFAULTS = {
  /**
   * Degrees accumulated per unit of |deltaY|.
   * Mouse notch (~100) → ~7.5°; light trackpad deltas stay subtle.
   */
  speed: 0.075,
  /** Pivot preset or any CSS transform-origin. */
  pivot: 'center',
  /** Spin sense while scrolling (CSS/GSAP: positive = clockwise). */
  direction: 'clockwise' as RotateDirection,
} as const;

/**
 * Resolve a pivot keyword or pass through a raw CSS transform-origin.
 * Reuses TiltOnScroll presets (`center`, `top`, …).
 */
export function resolveRotatePivot(pivot: string | null | undefined): string {
  return resolveTiltPivot(pivot ?? ROTATE_ON_SCROLL_DEFAULTS.pivot);
}

/** Degrees per |deltaY| unit (prop name `speed`). */
export function readRotateSpeed(el: HTMLElement): number {
  const raw = el.dataset.rotateSpeed;
  const n = raw === undefined ? Number.NaN : Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : ROTATE_ON_SCROLL_DEFAULTS.speed;
}

export function readRotatePivot(el: HTMLElement): string {
  return resolveRotatePivot(el.dataset.rotatePivot);
}

/**
 * Spin direction. Accepts `clockwise` / `counterclockwise` (and `ccw` alias).
 * Invalid / missing → default clockwise.
 */
export function readRotateDirection(el: HTMLElement): RotateDirection {
  const raw = (el.dataset.rotateDirection ?? '').trim().toLowerCase();
  if (raw === 'counterclockwise' || raw === 'ccw') {
    return 'counterclockwise';
  }
  return 'clockwise';
}

/**
 * Rotation delta from a wheel detail: uses |deltaY| so any scroll direction spins.
 * Positive result = clockwise (GSAP / CSS convention).
 */
export function rotationDeltaFromScroll(
  deltaY: number,
  speed: number,
  direction: RotateDirection
): number {
  if (!Number.isFinite(deltaY) || deltaY === 0) {
    return 0;
  }
  if (!Number.isFinite(speed) || speed <= 0) {
    return 0;
  }
  const sign = direction === 'clockwise' ? 1 : -1;
  return Math.abs(deltaY) * speed * sign;
}
