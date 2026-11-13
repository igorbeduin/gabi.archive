/** Sync SVG feMorphology / blur / threshold for HaloTitle sticker layers.
 *  For popOnHover, builds a dashed SVG path along the halo perimeter by
 *  rasterizing the title glyphs, running them through the *same live*
 *  SVG filter (`ctx.filter = url(#…)`), then tracing the outer contour.
 */

import { homePerfRecord, homePerfTimeSync, isHomePerfEnabled } from './home-perf';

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

function popDashThicknessEm(root: HTMLElement): number {
  return Math.max(0.01, cssNumber(root, '--pop-dash-thickness', 0.04));
}

function popDashLengthEm(root: HTMLElement): number {
  return Math.max(0.02, cssNumber(root, '--pop-dash-length', 0.12));
}

function popDashGapEm(root: HTMLElement): number {
  return Math.max(0.01, cssNumber(root, '--pop-dash-gap', 0.08));
}

function setThresholdMatrix(el: SVGFEColorMatrixElement, t: number): void {
  const slope = 40;
  const intercept = -slope * t;
  el.setAttribute('values', `1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 ${slope} ${intercept}`);
}

type Pt = { x: number; y: number };

/**
 * Moore-neighbor boundary trace on a binary alpha mask.
 * Returns the longest closed contour (outer perimeter of the halo blob).
 */
function extractOuterContour(mask: Uint8Array, w: number, h: number): Pt[] {
  const at = (x: number, y: number): boolean => {
    if (x < 0 || y < 0 || x >= w || y >= h) {
      return false;
    }
    return mask[y * w + x] > 0;
  };

  // Find leftmost solid pixel of the topmost row that has any solid.
  let startX = -1;
  let startY = -1;
  outer: for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (at(x, y) && !at(x - 1, y)) {
        startX = x;
        startY = y;
        break outer;
      }
    }
  }
  if (startX < 0) {
    return [];
  }

  // 8-connected directions clockwise starting east.
  const dx = [1, 1, 0, -1, -1, -1, 0, 1];
  const dy = [0, 1, 1, 1, 0, -1, -1, -1];

  const points: Pt[] = [];
  let x = startX;
  let y = startY;
  let dir = 0; // came from west → look east-ish
  const maxSteps = w * h * 2;

  for (let step = 0; step < maxSteps; step++) {
    points.push({ x, y });
    // Start search from dir-2 (turn left bias) for outer contour.
    let found = false;
    for (let i = 0; i < 8; i++) {
      const nd = (dir + 6 + i) % 8; // start two steps back (left)
      const nx = x + dx[nd];
      const ny = y + dy[nd];
      if (at(nx, ny)) {
        x = nx;
        y = ny;
        dir = nd;
        found = true;
        break;
      }
    }
    if (!found) {
      break;
    }
    if (x === startX && y === startY && points.length > 8) {
      break;
    }
  }

  return points;
}

/** Light polyline simplification (every nth + keep turns). */
function simplifyContour(points: Pt[], step: number): Pt[] {
  if (points.length <= 8) {
    return points;
  }
  const s = Math.max(1, Math.round(step));
  const out: Pt[] = [];
  for (let i = 0; i < points.length; i += s) {
    out.push(points[i]);
  }
  const first = points[0];
  const last = out[out.length - 1];
  if (!last || last.x !== first.x || last.y !== first.y) {
    out.push(first);
  }
  return out;
}

function pointsToPath(points: Pt[], scale: number): string {
  if (points.length < 3) {
    return '';
  }
  // Canvas px → CSS px in the padded SVG viewBox (0,0 = wrap top-left = fill − pad).
  // Do NOT subtract pad: that would shift the contour toward the top-left.
  const to = (p: Pt) => {
    const x = (p.x + 0.5) / scale;
    const y = (p.y + 0.5) / scale;
    return `${x.toFixed(2)} ${y.toFixed(2)}`;
  };
  let d = `M ${to(points[0])}`;
  for (let i = 1; i < points.length; i++) {
    d += ` L ${to(points[i])}`;
  }
  d += ' Z';
  return d;
}

/** Chaikin corner-cutting for a closed polyline. */
function smoothContour(points: Pt[], iterations: number): Pt[] {
  if (points.length < 4) {
    return points;
  }
  let pts = points[points.length - 1] === points[0] ? points.slice(0, -1) : points.slice();
  for (let iter = 0; iter < iterations; iter++) {
    const next: Pt[] = [];
    const n = pts.length;
    for (let i = 0; i < n; i++) {
      const p0 = pts[i];
      const p1 = pts[(i + 1) % n];
      next.push({
        x: 0.75 * p0.x + 0.25 * p1.x,
        y: 0.75 * p0.y + 0.25 * p1.y,
      });
      next.push({
        x: 0.25 * p0.x + 0.75 * p1.x,
        y: 0.25 * p0.y + 0.75 * p1.y,
      });
    }
    pts = next;
  }
  pts.push(pts[0]);
  return pts;
}

/**
 * Px de tela por px de layout, a partir da largura medida na tela
 * (`getBoundingClientRect`) e da largura de layout do mesmo elemento.
 * Sem largura de layout válida, 1.
 */
function screenPxPerLayoutPx(screenWidth: number, layoutWidth: number): number {
  if (!(layoutWidth > 0) || !(screenWidth > 0)) {
    return 1;
  }
  const ratio = screenWidth / layoutWidth;
  return Number.isFinite(ratio) ? ratio : 1;
}

/** Largura de layout (border-box, fracionária; o `offsetWidth` arredonda para inteiro). */
function layoutWidthOf(el: HTMLElement): number {
  const cs = getComputedStyle(el);
  const width = Number.parseFloat(cs.width);
  if (!Number.isFinite(width)) {
    return el.offsetWidth;
  }
  if (cs.boxSizing === 'border-box') {
    return width;
  }
  const extra = [cs.paddingLeft, cs.paddingRight, cs.borderLeftWidth, cs.borderRightWidth]
    .map((v) => Number.parseFloat(v) || 0)
    .reduce((sum, v) => sum + v, 0);
  return width + extra;
}

/**
 * Caixa da camada fill: origem em px de tela (para subtrair dos rects) e
 * tamanho em px de layout, com o fator entre os dois.
 *
 * O ghost é um SVG dentro do mesmo ancestral escalado que o texto (a Home
 * encolhe com `transform: scale` para caber na janela, #330): ele desenha em
 * px de layout, mas `getBoundingClientRect` devolve px de tela. Sem dividir
 * pelo fator, a escala entra duas vezes e o contorno sai encolhido e puxado
 * para o canto superior esquerdo (#416).
 *
 * Premissas: escala uniforme mais translate nos ancestrais (o fator sai da
 * largura e vale para os dois eixos; rotação ou `scale(x, y)` desigual não
 * são cobertos) e nenhum `scale` na própria fill ou no lift, que o ghost não
 * acompanha (o HaloTitle já proíbe scale na fill: desalinha as camadas).
 */
type FillFrame = {
  /** Canto superior esquerdo da fill na tela. */
  screenLeft: number;
  screenTop: number;
  /** Tamanho da fill em px de layout. */
  width: number;
  height: number;
  /** Px de tela por px de layout (1 sem transform de escala nos ancestrais). */
  screenPerLayout: number;
};

function measureFillFrame(fillEl: HTMLElement): FillFrame {
  const rect = fillEl.getBoundingClientRect();
  const screenPerLayout = screenPxPerLayoutPx(rect.width, layoutWidthOf(fillEl));
  return {
    screenLeft: rect.left,
    screenTop: rect.top,
    width: rect.width / screenPerLayout,
    height: rect.height / screenPerLayout,
    screenPerLayout,
  };
}

/**
 * Pinta os glifos do título num canvas em px de layout (quem chama pode dar
 * `ctx.scale` para supersampling). Usa as caixas da fill viva para o kerning e
 * o deslocamento da fonte pixel baterem. Spans com vários glifos são pintados
 * glifo a glifo pelos rects de `Range`, para respeitar o letter-spacing do CSS
 * como o halo HTML. Os rects vêm em px de tela e passam para px de layout
 * (`frame.screenPerLayout`).
 */
function paintTitleSilhouette(
  ctx: CanvasRenderingContext2D,
  fillEl: HTMLElement,
  frame: FillFrame,
  pad: number
): void {
  // Centro vertical-esquerdo de um rect de tela, em px de layout do canvas.
  const anchor = (r: DOMRect | DOMRectReadOnly) => ({
    x: (r.left - frame.screenLeft) / frame.screenPerLayout + pad,
    y:
      (r.top - frame.screenTop) / frame.screenPerLayout +
      pad +
      r.height / frame.screenPerLayout / 2,
  });
  const parts = fillEl.querySelectorAll<HTMLElement>(
    '.dynamic-title__pixel, .dynamic-title__display'
  );
  ctx.fillStyle = '#000';

  for (const el of parts) {
    const text = el.textContent ?? '';
    if (!text) {
      continue;
    }
    const cs = getComputedStyle(el);
    ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    // Do not set ctx.letterSpacing when drawing per-glyph — Range rects
    // already include CSS letter-spacing.
    if ('letterSpacing' in ctx) {
      (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = '0px';
    }

    if (text.length === 1) {
      const r = el.getBoundingClientRect();
      // alphabetic baseline ≈ bottom of content box minus descender slack;
      // for display/pixel fonts with line-height:1, box bottom tracks well
      // after a small ascent-based nudge from actualBoundingBox.
      ctx.textBaseline = 'middle';
      const { x, y } = anchor(r);
      ctx.fillText(text, x, y);
      continue;
    }

    // Per-glyph Range boxes match CSS layout (letter-spacing, transforms).
    const textNode = el.firstChild;
    if (!textNode || textNode.nodeType !== Node.TEXT_NODE) {
      const { x, y } = anchor(el.getBoundingClientRect());
      ctx.textBaseline = 'middle';
      ctx.fillText(text, x, y);
      continue;
    }

    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (!ch || ch === '\n') {
        continue;
      }
      const range = document.createRange();
      range.setStart(textNode, i);
      range.setEnd(textNode, i + 1);
      const rects = range.getClientRects();
      range.detach?.();
      const r = rects[0];
      if (!r || r.width < 0.1) {
        continue;
      }
      const { x, y } = anchor(r);
      ctx.textBaseline = 'middle';
      ctx.fillText(ch, x, y);
    }
  }
}

/**
 * Run painted glyphs through the live HaloTitle SVG filter (same morph / blur /
 * threshold / flood instance as the pink sticker), then return a binary mask.
 */
function rasterizeHaloSilhouetteMask(
  root: HTMLElement,
  fillEl: HTMLElement,
  frame: FillFrame,
  pad: number,
  rasterScale: number,
  radius: number,
  std: number
): { mask: Uint8Array; cw: number; ch: number } | null {
  const filterEl = root.querySelector('filter');
  const morph = root.querySelector('feMorphology[data-halo-morph]');
  const blur = root.querySelector('feGaussianBlur[data-halo-blur]');
  if (!(filterEl instanceof SVGFilterElement) || !filterEl.id) {
    return null;
  }
  if (!(morph instanceof SVGFEMorphologyElement)) {
    return null;
  }

  const vbW = frame.width + pad * 2;
  const vbH = frame.height + pad * 2;
  const cw = Math.ceil(vbW * rasterScale);
  const ch = Math.ceil(vbH * rasterScale);
  if (cw < 2 || ch < 2 || cw * ch > 6_000_000) {
    return null;
  }

  const src = document.createElement('canvas');
  src.width = cw;
  src.height = ch;
  const srcCtx = src.getContext('2d', { willReadFrequently: true });
  if (!srcCtx) {
    return null;
  }
  srcCtx.clearRect(0, 0, cw, ch);
  srcCtx.save();
  srcCtx.scale(rasterScale, rasterScale);
  paintTitleSilhouette(srcCtx, fillEl, frame, pad);
  srcCtx.restore();

  const out = document.createElement('canvas');
  out.width = cw;
  out.height = ch;
  const ctx = out.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    return null;
  }

  // Scale filter kernel to the hi-res canvas so user-space radius matches CSS px
  // when the source glyphs are painted at `rasterScale`. Restore immediately after
  // draw so the visible pink halo never keeps the scaled attrs.
  const prevRadius = morph.getAttribute('radius');
  const prevStd =
    blur instanceof SVGFEGaussianBlurElement ? blur.getAttribute('stdDeviation') : null;
  morph.setAttribute('radius', (radius * rasterScale).toFixed(2));
  if (blur instanceof SVGFEGaussianBlurElement) {
    blur.setAttribute('stdDeviation', (std * rasterScale).toFixed(2));
  }

  try {
    ctx.clearRect(0, 0, cw, ch);
    ctx.filter = `url(#${filterEl.id})`;
    ctx.drawImage(src, 0, 0);
    ctx.filter = 'none';
  } finally {
    if (prevRadius != null) {
      morph.setAttribute('radius', prevRadius);
    }
    if (blur instanceof SVGFEGaussianBlurElement && prevStd != null) {
      blur.setAttribute('stdDeviation', prevStd);
    }
  }

  const data = ctx.getImageData(0, 0, cw, ch).data;
  const mask = new Uint8Array(cw * ch);
  // Flood+composite sticker is opaque; tolerate slight AA on the perimeter.
  for (let i = 0, p = 0; i < mask.length; i++, p += 4) {
    mask[i] = data[p + 3] >= 128 ? 255 : 0;
  }
  return { mask, cw, ch };
}

type HaloLayoutParams = {
  fontSize: number;
  radius: number;
  std: number;
  t: number;
};

function readHaloLayoutParams(root: HTMLElement): HaloLayoutParams | null {
  const sample =
    root.querySelector<HTMLElement>('.halo-title__halo .dynamic-title__display') ||
    root.querySelector<HTMLElement>('.halo-title__halo .dynamic-title__pixel') ||
    root.querySelector<HTMLElement>('.halo-title__halo .dynamic-title');
  if (!sample) {
    return null;
  }

  const fontSize = Number.parseFloat(getComputedStyle(sample).fontSize);
  if (!Number.isFinite(fontSize) || fontSize <= 0) {
    return null;
  }

  return {
    fontSize,
    // 0.92: dilate grows roughly like a centered stroke.
    radius: Math.max(1, fontSize * haloThicknessEm(root) * 0.92),
    std: fontSize * haloSoftnessEm(root),
    t: haloThreshold(root),
  };
}

function syncGhostPerimeter(
  root: HTMLElement,
  fontSize: number,
  radius: number,
  std: number,
  _t: number
): void {
  if (!root.hasAttribute('data-pop-on-hover')) {
    return;
  }

  const wrap = root.querySelector<HTMLElement>('[data-halo-ghost]');
  const svg = root.querySelector<SVGSVGElement>('[data-halo-ghost-svg]');
  const path = root.querySelector<SVGPathElement>('[data-halo-ghost-path]');
  const fillEl = root.querySelector<HTMLElement>('.halo-title__fill');
  if (!wrap || !svg || !path || !fillEl) {
    return;
  }

  const frame = measureFillFrame(fillEl);
  if (frame.width < 1 || frame.height < 1) {
    path.setAttribute('d', '');
    return;
  }

  const pad = Math.ceil(radius + std * 4 + fontSize * popDashThicknessEm(root) + 8);
  const rasterScale = Math.min(3, Math.max(2, Math.round(window.devicePixelRatio || 1) + 1));

  const raster = rasterizeHaloSilhouetteMask(root, fillEl, frame, pad, rasterScale, radius, std);
  if (!raster) {
    path.setAttribute('d', '');
    return;
  }

  const { mask, cw, ch } = raster;
  const contour = extractOuterContour(mask, cw, ch);
  const simplified = smoothContour(
    simplifyContour(contour, Math.max(2, Math.round(rasterScale * 1.5))),
    2
  );
  const d = pointsToPath(simplified, rasterScale);

  const strokeW = Math.max(1, fontSize * popDashThicknessEm(root));
  const dash = Math.max(1, fontSize * popDashLengthEm(root));
  const gap = Math.max(1, fontSize * popDashGapEm(root));
  const color =
    root.style.getPropertyValue('--pop-dash-color').trim() ||
    getComputedStyle(root).getPropertyValue('--pop-dash-color').trim() ||
    '#000000';

  const vbW = frame.width + pad * 2;
  const vbH = frame.height + pad * 2;
  wrap.style.left = `${-pad}px`;
  wrap.style.top = `${-pad}px`;
  wrap.style.width = `${vbW}px`;
  wrap.style.height = `${vbH}px`;
  svg.setAttribute('viewBox', `0 0 ${vbW.toFixed(2)} ${vbH.toFixed(2)}`);
  svg.setAttribute('width', String(vbW));
  svg.setAttribute('height', String(vbH));

  path.setAttribute('d', d);
  path.setAttribute('stroke', color);
  path.setAttribute('stroke-width', strokeW.toFixed(2));
  path.setAttribute('stroke-dasharray', `${dash.toFixed(2)} ${gap.toFixed(2)}`);
  path.setAttribute('stroke-linecap', 'round');
  path.setAttribute('stroke-linejoin', 'round');
  path.setAttribute('fill', 'none');
}

function buildPopGhost(root: HTMLElement): void {
  const params = readHaloLayoutParams(root);
  if (!params) {
    return;
  }

  const ghostStart = isHomePerfEnabled() ? performance.now() : 0;
  syncGhostPerimeter(root, params.fontSize, params.radius, params.std, params.t);
  root.dataset.haloGhostReady = 'true';

  if (isHomePerfEnabled()) {
    const text = root.querySelector('.halo-title__fill')?.textContent?.trim().slice(0, 24) || '?';
    homePerfRecord('halo:ghost', performance.now() - ghostStart, { text, lazy: true });
  }
}

/**
 * Defer expensive canvas/contour ghost work until first hover/focus.
 * Parent `<a>` / `button` hosts (HomeNav) also arm so CSS parent:hover still works.
 */
function armPopGhostLazy(root: HTMLElement): void {
  if (!root.hasAttribute('data-pop-on-hover')) {
    return;
  }
  if (root.dataset.haloGhostArmed === 'true') {
    return;
  }
  root.dataset.haloGhostArmed = 'true';

  const onDemand = () => {
    if (root.dataset.haloGhostReady === 'true') {
      return;
    }
    buildPopGhost(root);
  };

  root.addEventListener('pointerenter', onDemand);
  root.addEventListener('focusin', onDemand);

  const host = root.closest('a, button, [data-halo-pop-host]');
  if (host instanceof HTMLElement && host !== root) {
    host.addEventListener('pointerenter', onDemand);
    host.addEventListener('focusin', onDemand);
  }
}

export function syncHaloTitle(root: HTMLElement): void {
  const morph = root.querySelector('feMorphology[data-halo-morph]');
  const blur = root.querySelector('feGaussianBlur[data-halo-blur]');
  const threshold = root.querySelector('feColorMatrix[data-halo-threshold]');
  const flood = root.querySelector('feFlood[data-halo-flood]');
  const params = readHaloLayoutParams(root);
  if (!(morph instanceof SVGFEMorphologyElement) || !params) {
    return;
  }

  const { fontSize, radius, std, t } = params;
  morph.setAttribute('radius', radius.toFixed(2));

  // Softness: blur after dilate rounds the square morphology kernel, then
  // threshold re-hardens alpha into a sticker silhouette.
  if (blur instanceof SVGFEGaussianBlurElement) {
    blur.setAttribute('stdDeviation', std.toFixed(2));
  }

  if (threshold instanceof SVGFEColorMatrixElement) {
    setThresholdMatrix(threshold, t);
  }

  if (flood instanceof SVGFEFloodElement) {
    const color =
      root.style.getPropertyValue('--halo-color').trim() ||
      getComputedStyle(root).getPropertyValue('--halo-color').trim() ||
      '#FDC5F6';
    flood.setAttribute('flood-color', color);
  }

  // --pop-offset-em is authored in em of the *title* size; resolve to px so
  // translateY does not use the root's inherited 16px font-size.
  if (root.hasAttribute('data-pop-on-hover')) {
    const popEm = cssNumber(root, '--pop-offset-em', 0.15);
    root.style.setProperty('--pop-offset', `${(fontSize * popEm).toFixed(2)}px`);
  }

  armPopGhostLazy(root);

  // Rebuild ghost only after the first hover (or after it was already built).
  if (root.dataset.haloGhostReady === 'true') {
    const ghostStart = isHomePerfEnabled() ? performance.now() : 0;
    syncGhostPerimeter(root, fontSize, radius, std, t);
    if (isHomePerfEnabled()) {
      const text = root.querySelector('.halo-title__fill')?.textContent?.trim().slice(0, 24) || '?';
      homePerfRecord('halo:ghost', performance.now() - ghostStart, { text, resize: true });
    }
  }
}

type HaloRo = ResizeObserver & { __haloObserved?: WeakSet<Element> };

declare global {
  interface Window {
    __haloTitleRO?: HaloRo;
  }
}

export function syncAllHaloTitles(): void {
  const run = () => {
    document.querySelectorAll<HTMLElement>('[data-halo-title]').forEach(syncHaloTitle);
  };
  if (isHomePerfEnabled()) {
    homePerfTimeSync('halo:sync-all', run, {
      count: document.querySelectorAll('[data-halo-title]').length,
    });
  } else {
    run();
  }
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
  const run = () => {
    syncAllHaloTitles();
    observeHaloTitles();
  };
  if (document.fonts?.ready) {
    document.fonts.ready.then(run).catch(run);
  } else {
    run();
  }
  // Passes after layout/fonts settle (Storybook / Astro hydration).
  requestAnimationFrame(() => requestAnimationFrame(run));
  window.setTimeout(run, 100);
  window.setTimeout(run, 400);
}
