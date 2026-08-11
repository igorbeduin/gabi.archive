/** Sync SVG feMorphology / blur / threshold for HaloTitle sticker layers. */

function cssNumber(root: HTMLElement, prop: string, fallback: number): number {
  const raw =
    root.style.getPropertyValue(prop).trim() ||
    getComputedStyle(root).getPropertyValue(prop).trim();
  const n = Number.parseFloat(raw);
  return Number.isFinite(n) ? n : fallback;
}

function haloThicknessEm(root: HTMLElement): number {
  const n = cssNumber(root, '--halo-thickness', 0.12);
  return n > 0 ? n : 0.12;
}

function haloSoftnessEm(root: HTMLElement): number {
  return Math.max(0, cssNumber(root, '--halo-softness', 0.02));
}

/** Alpha cutoff after blur (0–1). Higher → tighter silhouette. */
function haloThreshold(root: HTMLElement): number {
  return Math.min(0.95, Math.max(0, cssNumber(root, '--halo-threshold', 0)));
}

export function syncHaloTitle(root: HTMLElement): void {
  const morph = root.querySelector('feMorphology[data-halo-morph]');
  const blur = root.querySelector('feGaussianBlur[data-halo-blur]');
  const threshold = root.querySelector('feColorMatrix[data-halo-threshold]');
  const flood = root.querySelector('feFlood[data-halo-flood]');
  const sample =
    root.querySelector<HTMLElement>('.halo-title__halo .dynamic-title__display') ||
    root.querySelector<HTMLElement>('.halo-title__halo .dynamic-title__pixel') ||
    root.querySelector<HTMLElement>('.halo-title__halo .dynamic-title');
  if (!(morph instanceof SVGFEMorphologyElement) || !sample) {
    return;
  }

  const fontSize = Number.parseFloat(getComputedStyle(sample).fontSize);
  if (!Number.isFinite(fontSize) || fontSize <= 0) {
    return;
  }

  // 0.92: dilate cresce de forma ~uniforme vs stroke centrado.
  const radius = Math.max(1, fontSize * haloThicknessEm(root) * 0.92);
  morph.setAttribute('radius', radius.toFixed(2));

  // Softness: blur after dilate rounds the square morphology kernel, then
  // threshold re-hardens alpha into a sticker silhouette.
  if (blur instanceof SVGFEGaussianBlurElement) {
    const std = fontSize * haloSoftnessEm(root);
    blur.setAttribute('stdDeviation', std.toFixed(2));
  }

  if (threshold instanceof SVGFEColorMatrixElement) {
    const t = haloThreshold(root);
    const slope = 40;
    const intercept = -slope * t;
    threshold.setAttribute(
      'values',
      `1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 ${slope} ${intercept}`
    );
  }

  if (flood instanceof SVGFEFloodElement) {
    const color =
      root.style.getPropertyValue('--halo-color').trim() ||
      getComputedStyle(root).getPropertyValue('--halo-color').trim() ||
      '#FDC5F6';
    flood.setAttribute('flood-color', color);
  }
}

type HaloRo = ResizeObserver & { __haloObserved?: WeakSet<Element> };

declare global {
  interface Window {
    __haloTitleRO?: HaloRo;
  }
}

export function syncAllHaloTitles(): void {
  document.querySelectorAll<HTMLElement>('[data-halo-title]').forEach(syncHaloTitle);
}

function observeHaloTitles(): void {
  if (!window.__haloTitleRO) {
    window.__haloTitleRO = new ResizeObserver(() => syncAllHaloTitles());
    window.__haloTitleRO.__haloObserved = new WeakSet();
  }
  const ro = window.__haloTitleRO;
  const seen = ro.__haloObserved;
  if (!seen) {
    return;
  }
  document.querySelectorAll('[data-halo-title]').forEach((el) => {
    if (seen.has(el)) {
      return;
    }
    seen.add(el);
    ro.observe(el);
  });
}

export function initHaloTitles(): void {
  syncAllHaloTitles();
  observeHaloTitles();
}
