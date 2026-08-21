/**
 * Pure helpers for StarredLabel scroll-rotation props / data attributes.
 * Kept free of GSAP so Astro frontmatter can import safely during SSR.
 */

/** Chaveiro reference: angle 18°, duration 0.3s, origin top-center. */
export const STARRED_LABEL_SCROLL_DEFAULTS = {
  /** Max tilt in degrees (chaveiro: 18). */
  angle: 8,
  /** GSAP tween duration in seconds — higher = slower (chaveiro: 0.3). */
  speed: 0.45,
  /** Pivot preset or any CSS transform-origin (chaveiro: top / `50% 0%`). */
  pivot: 'center',
  /**
   * Peak desaturation while tilted (0 = none, 1 = strongest gray mix).
   * Drives brightness/contrast lift + color-mix (grayscale alone is a no-op
   * on near-black type / PNG star).
   */
  desaturate: 0.72,
} as const;

const PIVOT_PRESETS: Record<string, string> = {
  center: '50% 50%',
  top: '50% 0%',
  bottom: '50% 100%',
  left: '0% 50%',
  right: '100% 50%',
  'top-left': '0% 0%',
  'top-right': '100% 0%',
  'bottom-left': '0% 100%',
  'bottom-right': '100% 100%',
};

/**
 * Resolve a pivot keyword or pass through a raw CSS transform-origin
 * (e.g. `20% 40%`, `top center`).
 */
export function resolveScrollPivot(pivot: string | null | undefined): string {
  const raw = (pivot ?? STARRED_LABEL_SCROLL_DEFAULTS.pivot).trim();
  if (!raw) {
    return PIVOT_PRESETS.center;
  }
  const key = raw.toLowerCase();
  return PIVOT_PRESETS[key] ?? raw;
}

export function readScrollAngle(el: HTMLElement): number {
  const raw = el.dataset.scrollRotationAngle;
  const n = raw === undefined ? Number.NaN : Number(raw);
  return Number.isFinite(n) ? n : STARRED_LABEL_SCROLL_DEFAULTS.angle;
}

/** Duration in seconds (prop name `scrollRotationSpeed`). */
export function readScrollSpeed(el: HTMLElement): number {
  const raw = el.dataset.scrollRotationSpeed;
  const n = raw === undefined ? Number.NaN : Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : STARRED_LABEL_SCROLL_DEFAULTS.speed;
}

export function readScrollPivot(el: HTMLElement): string {
  return resolveScrollPivot(el.dataset.scrollPivot);
}

/**
 * Peak desaturation intensity while tilted (0–1). Clamped; invalid → default.
 */
export function readScrollTiltDesaturate(el: HTMLElement): number {
  const raw = el.dataset.scrollTiltDesaturate;
  const n = raw === undefined ? Number.NaN : Number(raw);
  if (!Number.isFinite(n)) {
    return STARRED_LABEL_SCROLL_DEFAULTS.desaturate;
  }
  return Math.min(1, Math.max(0, n));
}
