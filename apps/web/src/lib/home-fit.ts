/**
 * Uniform scale-to-fit for the Home collage artboard.
 *
 * The landing composition is authored at a fixed pixel size (stage 1280×640
 * + hint + nav + gaps). Laptop viewports (~1280×720 CSS, including 1080p at
 * 150% OS scale) clip the footer nav because html/body are overflow:hidden.
 * Scale the whole shell down uniformly; never scale up past 1.
 */

import { HOME_SECTION_DEFAULTS } from '@ui/CollageEditable/collage-home-persist';

/** Matches `gap: 0.75rem` on `.home-shell` at the 16px root. */
export const HOME_SHELL_GAP_PX = 12;

/**
 * Inset so scaled artboard (and HaloTitle overflow) does not sit flush
 * against the viewport edge. Matches `100cq* - 3rem` in Home.astro (24px/side).
 */
export const HOME_FIT_PADDING_PX = 24;

export const HOME_FIT_DESIGN_WIDTH = HOME_SECTION_DEFAULTS.stage.width ?? 1280;

export const HOME_FIT_DESIGN_HEIGHT =
  HOME_SECTION_DEFAULTS.stage.height +
  HOME_SECTION_DEFAULTS.hint.height +
  HOME_SECTION_DEFAULTS.nav.height +
  HOME_SHELL_GAP_PX * 2;

const VISUAL_OVERFLOW_SELECTORS = [
  '[data-home-section]',
  '[data-collage-editor-item]',
  '.collage__nav-link',
  '[data-text-composition]',
].join(',');

export function computeHomeFitScale(
  viewport: { width: number; height: number },
  design: { width: number; height: number } = {
    width: HOME_FIT_DESIGN_WIDTH,
    height: HOME_FIT_DESIGN_HEIGHT,
  },
  padding = HOME_FIT_PADDING_PX
): number {
  const availW = Math.max(1, viewport.width - padding * 2);
  const availH = Math.max(1, viewport.height - padding * 2);
  const sx = availW / Math.max(1, design.width);
  const sy = availH / Math.max(1, design.height);
  const scale = Math.min(1, sx, sy);
  if (!Number.isFinite(scale) || scale <= 0) {
    return 1;
  }
  return Math.round(scale * 10_000) / 10_000;
}

function readSectionTranslateY(el: HTMLElement | null): number {
  if (!el) {
    return 0;
  }
  const raw =
    el.style.getPropertyValue('--home-section-y') ||
    getComputedStyle(el).getPropertyValue('--home-section-y');
  const parsed = Number.parseFloat(raw);
  return Number.isFinite(parsed) ? parsed : 0;
}

function laidOutSize(value: number | undefined, fallback: number): number {
  return value && value > 1 ? value : fallback;
}

function readCurrentShellScale(shell: HTMLElement): number {
  const transform = getComputedStyle(shell).transform;
  if (transform && transform !== 'none') {
    try {
      const scaleX = new DOMMatrix(transform).a;
      if (Number.isFinite(scaleX) && scaleX > 0) {
        return scaleX;
      }
    } catch {
      // ignore invalid matrix
    }
  }
  return 1;
}

function isFitChrome(el: Element): boolean {
  return Boolean(
    el.closest(
      '.home-section__hud, .home-section__drag, .home-section__resize, .collage-editable__inspector'
    )
  );
}

/**
 * Union of overflowing stickers / nav labels in unscaled layout pixels.
 * getBoundingClientRect is screen-space, so divide by the current shell scale.
 */
export function unionHomeVisualOverflow(
  shell: HTMLElement,
  scale = readCurrentShellScale(shell)
): { width: number; height: number } {
  const origin = shell.getBoundingClientRect();
  const safeScale = scale > 0 ? scale : 1;
  let width = 0;
  let height = 0;
  if (origin.width < 2 || origin.height < 2) {
    return { width, height };
  }

  for (const node of shell.querySelectorAll<HTMLElement>(VISUAL_OVERFLOW_SELECTORS)) {
    if (isFitChrome(node)) {
      continue;
    }
    const box = node.getBoundingClientRect();
    if (box.width < 1 && box.height < 1) {
      continue;
    }
    width = Math.max(width, (box.right - origin.left) / safeScale);
    height = Math.max(height, (box.bottom - origin.top) / safeScale);
  }

  return { width, height };
}

export function measureHomeDesignSize(shell: HTMLElement): { width: number; height: number } {
  const stage = shell.querySelector<HTMLElement>('[data-home-section="stage"]');
  const hint = shell.querySelector<HTMLElement>('[data-home-section="hint"]');
  const nav = shell.querySelector<HTMLElement>('[data-home-section="nav"]');

  const width = Math.max(
    HOME_FIT_DESIGN_WIDTH,
    laidOutSize(stage?.offsetWidth, 0),
    laidOutSize(hint?.offsetWidth, 0),
    laidOutSize(nav?.offsetWidth, 0)
  );

  const heights = [
    laidOutSize(stage?.offsetHeight, HOME_SECTION_DEFAULTS.stage.height),
    laidOutSize(hint?.offsetHeight, HOME_SECTION_DEFAULTS.hint.height),
    laidOutSize(nav?.offsetHeight, HOME_SECTION_DEFAULTS.nav.height),
  ];
  const sections = [stage, hint, nav];
  let cursor = 0;
  let height = 0;
  for (let i = 0; i < heights.length; i += 1) {
    const y = readSectionTranslateY(sections[i] ?? null);
    height = Math.max(height, cursor + y + heights[i]);
    cursor += heights[i] + (i < heights.length - 1 ? HOME_SHELL_GAP_PX : 0);
  }

  const overflow = unionHomeVisualOverflow(shell);
  return {
    width: Math.max(width, Math.ceil(overflow.width)),
    height: Math.max(height, Math.ceil(overflow.height)),
  };
}

/**
 * Resolved uniform scale of the Home shell. Pointer deltas and
 * getBoundingClientRect offsets must be divided by this to write CSS px.
 */
export function readHomeFitScale(el: Element): number {
  const shell =
    el.closest<HTMLElement>('[data-home-sections]') ??
    document.querySelector('#home-container [data-home-sections]');
  if (shell instanceof HTMLElement) {
    const transform = getComputedStyle(shell).transform;
    if (transform && transform !== 'none') {
      try {
        const scaleX = new DOMMatrix(transform).a;
        if (Number.isFinite(scaleX) && scaleX > 0) {
          return scaleX;
        }
      } catch {
        // ignore invalid matrix
      }
    }
  }

  const host =
    el.closest<HTMLElement>('[data-home-fit]') ??
    document.querySelector('#home-container [data-home-fit]');
  if (host instanceof HTMLElement) {
    const raw =
      host.style.getPropertyValue('--home-fit-scale') ||
      getComputedStyle(host).getPropertyValue('--home-fit-scale');
    const parsed = Number.parseFloat(raw);
    if (Number.isFinite(parsed) && parsed > 0) {
      return parsed;
    }
  }

  return 1;
}

export function viewportPxToLayoutPx(el: Element, viewportPx: number): number {
  const scale = readHomeFitScale(el);
  return scale > 0 ? viewportPx / scale : viewportPx;
}

export function applyHomeFit(home: HTMLElement): number {
  const fit = home.querySelector<HTMLElement>('[data-home-fit]');
  const shell = home.querySelector<HTMLElement>('[data-home-sections]');
  if (!fit || !shell) {
    return 1;
  }

  const viewport = { width: fit.clientWidth, height: fit.clientHeight };
  if (viewport.width < 32 || viewport.height < 32) {
    const current = Number.parseFloat(fit.dataset.homeFitScale ?? '');
    return Number.isFinite(current) && current > 0 ? current : 1;
  }

  const design = measureHomeDesignSize(shell);
  const scale = computeHomeFitScale(viewport, design);

  shell.style.width = `${design.width}px`;
  shell.style.height = `${design.height}px`;
  fit.style.setProperty('--home-fit-design-w', `${design.width}px`);
  fit.style.setProperty('--home-fit-design-h', `${design.height}px`);
  fit.style.setProperty('--home-fit-scale', String(scale));
  fit.dataset.homeFitScale = String(scale);

  return scale;
}

export function initHomeFit(home: HTMLElement): () => void {
  const fit = home.querySelector<HTMLElement>('[data-home-fit]');
  const shell = home.querySelector<HTMLElement>('[data-home-sections]');
  if (!fit || !shell) {
    return () => {};
  }

  let cancelled = false;
  const applyIfLive = () => {
    if (!cancelled) {
      applyHomeFit(home);
    }
  };
  applyIfLive();
  const raf = requestAnimationFrame(applyIfLive);

  const ro = new ResizeObserver(applyIfLive);
  ro.observe(fit);
  window.addEventListener('resize', applyIfLive);
  window.addEventListener('load', applyIfLive);
  void document.fonts?.ready.then(applyIfLive);

  return () => {
    cancelled = true;
    cancelAnimationFrame(raf);
    ro.disconnect();
    window.removeEventListener('resize', applyIfLive);
    window.removeEventListener('load', applyIfLive);
  };
}
