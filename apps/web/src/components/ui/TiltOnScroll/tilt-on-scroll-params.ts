/**
 * Pure helpers for TiltOnScroll props / data attributes.
 * Kept free of GSAP so Astro frontmatter can import safely during SSR.
 */

/** Defaults tuned for Home labels (chaveiro: angle 18°, duration 0.3s, top pivot). */
export const TILT_ON_SCROLL_DEFAULTS = {
  /** Max tilt in degrees (chaveiro: 18). */
  angle: 8,
  /** GSAP tween duration in seconds — higher = slower (chaveiro: 0.3). */
  speed: 0.45,
  /** Pivot preset or any CSS transform-origin (chaveiro: top / `50% 0%`). */
  pivot: 'center',
  /**
   * Peak opacity drop while tilted (0 = none, 1 = fully transparent).
   * At tilt=1 → opacity = 1 − fade (default 0.55 → opacity 0.45).
   */
  fade: 0.55,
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
export function resolveTiltPivot(pivot: string | null | undefined): string {
  const raw = (pivot ?? TILT_ON_SCROLL_DEFAULTS.pivot).trim();
  if (!raw) {
    return PIVOT_PRESETS.center;
  }
  const key = raw.toLowerCase();
  return PIVOT_PRESETS[key] ?? raw;
}

export function readTiltAngle(el: HTMLElement): number {
  const raw = el.dataset.tiltAngle;
  const n = raw === undefined ? Number.NaN : Number(raw);
  return Number.isFinite(n) ? n : TILT_ON_SCROLL_DEFAULTS.angle;
}

/** Duration in seconds (prop name `speed`). */
export function readTiltSpeed(el: HTMLElement): number {
  const raw = el.dataset.tiltSpeed;
  const n = raw === undefined ? Number.NaN : Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : TILT_ON_SCROLL_DEFAULTS.speed;
}

export function readTiltPivot(el: HTMLElement): string {
  return resolveTiltPivot(el.dataset.tiltPivot);
}

/**
 * Normalize Astro/Storybook `fade` prop: `false` → 0 (tilt without opacity drop),
 * `true` / omitted → default, numbers clamped to 0–1.
 */
export function normalizeTiltFade(fade: number | boolean | undefined): number {
  if (fade === false) {
    return 0;
  }
  if (fade === true || fade === undefined) {
    return TILT_ON_SCROLL_DEFAULTS.fade;
  }
  if (!Number.isFinite(fade)) {
    return TILT_ON_SCROLL_DEFAULTS.fade;
  }
  return Math.min(1, Math.max(0, fade));
}

/**
 * Peak opacity-drop intensity while tilted (0–1). Clamped; invalid → default.
 * `data-tilt-fade="false"` is treated as 0 (no opacity change).
 */
export function readTiltFade(el: HTMLElement): number {
  const raw = el.dataset.tiltFade;
  if (raw === undefined) {
    return TILT_ON_SCROLL_DEFAULTS.fade;
  }
  if (raw === 'false') {
    return 0;
  }
  if (raw === 'true') {
    return TILT_ON_SCROLL_DEFAULTS.fade;
  }
  const n = Number(raw);
  if (!Number.isFinite(n)) {
    return TILT_ON_SCROLL_DEFAULTS.fade;
  }
  return Math.min(1, Math.max(0, n));
}

/**
 * When true, flip scroll-tilt rotation sign (up ↔ down vs default / keychain).
 * Reads `data-tilt-invert="true"`; anything else → false.
 */
export function readTiltInvert(el: HTMLElement): boolean {
  return el.dataset.tiltInvert === 'true';
}
