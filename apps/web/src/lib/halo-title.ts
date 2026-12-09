/** Sync SVG feMorphology / blur / threshold for HaloTitle sticker layers.
 *  For popOnHover, builds a dashed SVG path along the halo perimeter by
 *  rasterizing the title glyphs, running them through the *same live*
 *  SVG filter (`ctx.filter = url(#…)`), then tracing the outer contour.
 */

import { DEFAULT_SITE_COLORS } from '@gabi/catalog/site-colors';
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
 * Caixa da camada fill em px de layout, com a origem e a escala em px de tela.
 * Um ancestral com `transform: scale` (a Home encolhida, #330) faz o
 * `getBoundingClientRect` medir em px de tela, mas o SVG do ghost vive dentro
 * desse ancestral, em px de layout (#416): toda medida passa por `sx`/`sy`.
 * Cobre escala e translação; ancestral girado ou com skew não é tratado.
 */
type LayoutFrame = {
  left: number;
  top: number;
  width: number;
  height: number;
  sx: number;
  sy: number;
};

function measureLayoutFrame(fillEl: HTMLElement): LayoutFrame | null {
  const rect = fillEl.getBoundingClientRect();
  // `width`/`height` computados são px de layout com fração (offset* arredonda).
  const cs = getComputedStyle(fillEl);
  const width = Number.parseFloat(cs.width) || fillEl.offsetWidth;
  const height = Number.parseFloat(cs.height) || fillEl.offsetHeight;
  if (!(width >= 1 && height >= 1 && rect.width > 0 && rect.height > 0)) {
    return null;
  }
  return {
    left: rect.left,
    top: rect.top,
    width,
    height,
    sx: rect.width / width,
    sy: rect.height / height,
  };
}

/**
 * Desenha `text` na caixa `r` (px de tela), em px de layout. Por padrão (ghost), centrado na
 * vertical; com `alphabetic` (halo estático, #649), na linha de base que o DOM usa: a caixa do
 * texto é a área de conteúdo (ascendente + descendente da fonte), centrada na linha.
 */
function fillGlyphAt(
  ctx: CanvasRenderingContext2D,
  text: string,
  r: DOMRect,
  frame: LayoutFrame,
  pad: number,
  alphabetic = false
): void {
  const x = (r.left - frame.left) / frame.sx + pad;
  if (!alphabetic) {
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x, (r.top - frame.top + r.height / 2) / frame.sy + pad);
    return;
  }
  ctx.textBaseline = 'alphabetic';
  const m = ctx.measureText(text);
  const ascent = m.fontBoundingBoxAscent;
  const box = r.height / frame.sy;
  const y =
    (r.top - frame.top) / frame.sy + (box - (ascent + m.fontBoundingBoxDescent)) / 2 + ascent;
  ctx.fillText(text, x, y + pad);
}

/**
 * O caractere como o CSS o mostra (`text-transform`), para o canvas desenhar os mesmos glifos do
 * DOM, na língua do elemento (`lang`). `wordStart`: o caractere abre uma palavra (vale para
 * `capitalize`). Aqui só o espaço em branco separa palavras; hífen, apóstrofo e pontuação não
 * (o CSS usa a segmentação de palavras da língua).
 */
function transformedChar(
  ch: string,
  transform: string,
  wordStart: boolean,
  lang: string | undefined
): string {
  const upper = transform === 'uppercase' || (transform === 'capitalize' && wordStart);
  if (!upper && transform !== 'lowercase') {
    return ch;
  }
  try {
    return upper ? ch.toLocaleUpperCase(lang) : ch.toLocaleLowerCase(lang);
  } catch {
    // `lang` inválido (RangeError): sem locale, em vez de cortar o desenho de todos os títulos.
    return upper ? ch.toLocaleUpperCase() : ch.toLocaleLowerCase();
  }
}

/**
 * Desenha os glifos do título num canvas, em px de CSS (quem chama pode usar `ctx.scale`). Usa as
 * caixas de layout da camada de tinta, para o kerning e o deslocamento da letra pixelada baterem.
 * Os spans de vários glifos são desenhados glifo a glifo pelas caixas de `Range`, que já incluem o
 * `letter-spacing` do CSS, como no halo em HTML.
 */
function paintTitleSilhouette(
  ctx: CanvasRenderingContext2D,
  fillEl: HTMLElement,
  frame: LayoutFrame,
  pad: number,
  alphabetic = false
): void {
  const parts = fillEl.querySelectorAll<HTMLElement>(
    '.dynamic-title__pixel, .dynamic-title__display'
  );
  ctx.fillStyle = '#000';
  // Último caractere já visto: decide o começo de palavra do `capitalize` entre as partes.
  let previous = '';

  for (const el of parts) {
    const text = el.textContent ?? '';
    if (!text) {
      continue;
    }
    const cs = getComputedStyle(el);
    const lang = el.closest('[lang]')?.getAttribute('lang') || undefined;
    const shown = (ch: string, before: string) =>
      transformedChar(ch, cs.textTransform, before === '' || /\s/.test(before), lang);
    ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    // Sem `ctx.letterSpacing` no desenho glifo a glifo: as caixas de `Range` já incluem o
    // `letter-spacing` do CSS.
    if ('letterSpacing' in ctx) {
      (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = '0px';
    }

    // Caixas de `Range` por glifo, iguais às do layout do CSS (letter-spacing, transforms). O texto
    // anda por code point (`[...text]`); o `Range`, por code unit (`raw.length`).
    const chars = [...text];
    const textNode = el.firstChild;
    if (chars.length === 1 || !textNode || textNode.nodeType !== Node.TEXT_NODE) {
      const glyphs = chars.map((ch, i) => shown(ch, i === 0 ? previous : chars[i - 1])).join('');
      fillGlyphAt(ctx, glyphs, el.getBoundingClientRect(), frame, pad, alphabetic);
      previous = chars[chars.length - 1];
      continue;
    }

    let offset = 0;
    for (const [i, raw] of chars.entries()) {
      const start = offset;
      offset += raw.length;
      const ch = shown(raw, i === 0 ? previous : chars[i - 1]);
      if (ch === '\n') {
        continue;
      }
      const range = document.createRange();
      range.setStart(textNode, start);
      range.setEnd(textNode, offset);
      const rects = range.getClientRects();
      range.detach?.();
      const r = rects[0];
      if (!r || r.width < 0.1) {
        continue;
      }
      fillGlyphAt(ctx, ch, r, frame, pad, alphabetic);
    }
    previous = chars[chars.length - 1];
  }
}

/**
 * Passa os glifos desenhados pelo mesmo filtro SVG ao vivo do HaloTitle (a mesma instância de
 * dilate, blur, threshold e flood do halo). O canvas devolvido já tem o halo na cor do flood: é a
 * imagem estática das listas (#649) e a base da máscara do ghost. `source` é o canvas só com os
 * glifos, para quem precisa conferir que o filtro desenhou (`haloFilterAreas`).
 */
function rasterizeHaloCanvas(
  root: HTMLElement,
  fillEl: HTMLElement,
  frame: LayoutFrame,
  pad: number,
  scale: number,
  radius: number,
  std: number,
  alphabetic = false
): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  cw: number;
  ch: number;
  source: CanvasRenderingContext2D;
} | null {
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
  const cw = Math.ceil(vbW * scale);
  const ch = Math.ceil(vbH * scale);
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
  srcCtx.scale(scale, scale);
  paintTitleSilhouette(srcCtx, fillEl, frame, pad, alphabetic);
  srcCtx.restore();

  const out = document.createElement('canvas');
  out.width = cw;
  out.height = ch;
  const ctx = out.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    return null;
  }

  // O kernel do filtro acompanha a escala do canvas, para o raio em espaço do usuário valer px de
  // CSS com os glifos desenhados em `scale`. Os atributos voltam logo depois do desenho, para o
  // halo visível nunca ficar com eles escalados.
  const prevRadius = morph.getAttribute('radius');
  const prevStd =
    blur instanceof SVGFEGaussianBlurElement ? blur.getAttribute('stdDeviation') : null;
  morph.setAttribute('radius', (radius * scale).toFixed(2));
  if (blur instanceof SVGFEGaussianBlurElement) {
    blur.setAttribute('stdDeviation', (std * scale).toFixed(2));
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

  return { canvas: out, ctx, cw, ch, source: srcCtx };
}

/** Pixels com alpha ≥ 128 (a parte opaca do desenho). */
function opaqueArea(ctx: CanvasRenderingContext2D, width: number, height: number): number {
  const data = ctx.getImageData(0, 0, width, height).data;
  let area = 0;
  for (let p = 3; p < data.length; p += 4) {
    if (data[p] >= 128) {
      area++;
    }
  }
  return area;
}

/**
 * Parte opaca dos glifos e do resultado. O filtro desenhou de fato se o resultado passou os glifos:
 * o dilate sempre cresce a silhueta. A string de `ctx.filter` não prova nada: sem suporte, a
 * atribuição vira uma propriedade comum e a leitura devolve o `url(#…)`; e há navegador que aceita
 * o `url()` sem desenhar o filtro SVG (sai só com os glifos pretos, ou vazio).
 */
function haloFilterAreas(raster: NonNullable<ReturnType<typeof rasterizeHaloCanvas>>) {
  return {
    glyphs: opaqueArea(raster.source, raster.cw, raster.ch),
    drawn: opaqueArea(raster.ctx, raster.cw, raster.ch),
  };
}

/** Máscara binária da silhueta do halo (contorno do ghost). */
function rasterizeHaloSilhouetteMask(
  root: HTMLElement,
  fillEl: HTMLElement,
  frame: LayoutFrame,
  pad: number,
  scale: number,
  radius: number,
  std: number
): { mask: Uint8Array; cw: number; ch: number } | null {
  const raster = rasterizeHaloCanvas(root, fillEl, frame, pad, scale, radius, std);
  if (!raster) {
    return null;
  }
  const { ctx, cw, ch } = raster;
  const data = ctx.getImageData(0, 0, cw, ch).data;
  const mask = new Uint8Array(cw * ch);
  // O flood com o composite sai opaco; o limiar tolera o antialiasing da borda.
  for (let i = 0, p = 0; i < mask.length; i++, p += 4) {
    mask[i] = data[p + 3] >= 128 ? 255 : 0;
  }
  return { mask, cw, ch };
}

/**
 * Folga, em em do título, para a tinta dos glifos que sai da caixa do halo (`line-height: 1`:
 * acentos como o de "Dragão" e descendentes passam da linha). Com 0,1 em os prints já saíam
 * iguais aos da região antiga; 0,25 em fica com margem (#649).
 */
export const HALO_FILTER_INK_EM = 0.25;

export type HaloFilterRegion = { x: string; y: string; width: string; height: string };

/**
 * Região do `<filter>` do halo (em `objectBoundingBox`, frações da caixa do `.halo-title__halo`),
 * justa ao que o filtro desenha: a caixa mais o raio do dilate, 3σ do blur, a tinta que vaza e
 * 2 px de antialiasing. A região antiga (`-100%` / `300%`, nove vezes a área do título) fazia a
 * GPU processar o filtro numa superfície enorme a cada hover das listas (#649). Arredonda para
 * fora, para nunca cortar a borda. `null` com a caixa vazia (título escondido): fica a região do
 * SSR até o ResizeObserver sincronizar de novo.
 */
export function haloFilterRegion(
  box: { width: number; height: number },
  fontSize: number,
  radius: number,
  std: number
): HaloFilterRegion | null {
  if (!(box.width > 0 && box.height > 0)) {
    return null;
  }
  const pad = radius + 3 * std + HALO_FILTER_INK_EM * fontSize + 2;
  const down = (v: number) => (Math.floor(v * 1e4) / 1e4).toFixed(4);
  const up = (v: number) => (Math.ceil(v * 1e4) / 1e4).toFixed(4);
  return {
    x: down(-pad / box.width),
    y: down(-pad / box.height),
    width: up(1 + (2 * pad) / box.width),
    height: up(1 + (2 * pad) / box.height),
  };
}

function syncFilterRegion(root: HTMLElement, fontSize: number, radius: number, std: number) {
  const filterEl = root.querySelector('filter');
  const haloEl = root.querySelector<HTMLElement>('.halo-title__halo');
  if (!(filterEl instanceof SVGFilterElement) || !haloEl) {
    return;
  }
  // Caixa de layout (offset*), sem o `transform: scale` da Home: a região é em espaço local.
  const box = { width: haloEl.offsetWidth, height: haloEl.offsetHeight };
  const region = haloFilterRegion(box, fontSize, radius, std);
  if (!region) {
    return;
  }
  // Só troca o que mudou: cada escrita invalida o filtro e repinta o halo.
  for (const [name, value] of Object.entries(region)) {
    if (filterEl.getAttribute(name) !== value) {
      filterEl.setAttribute(name, value);
    }
  }
}

let staticHaloSupport: boolean | undefined;

/** Conta os `loadingdone` do `document.fonts`: troca de fonte com a mesma largura muda a chave. */
let fontLoadEpoch = 0;

/**
 * O halo estático precisa de `ctx.filter` (Safari antes do 18 não tem) e das métricas
 * `fontBoundingBox*` do `measureText` (Firefox antes do 116 não tem): sem elas, fica o filtro ao
 * vivo.
 */
function canDrawStaticHalo(): boolean {
  if (staticHaloSupport === undefined) {
    const probe = document.createElement('canvas').getContext('2d');
    const metrics = probe?.measureText('x');
    staticHaloSupport =
      'filter' in CanvasRenderingContext2D.prototype &&
      Number.isFinite(metrics?.fontBoundingBoxAscent) &&
      Number.isFinite(metrics?.fontBoundingBoxDescent);
  }
  return staticHaloSupport;
}

/** Entradas do último desenho de cada halo estático; fora do DOM (revisão de segurança, #649). */
const staticHaloKeys = new WeakMap<HTMLElement, string>();

/**
 * Chave do último desenho que falhou em cada título: a mesma chave não tenta de novo (o raster e as
 * duas leituras de pixels custam caro justo nos navegadores que já pagam o filtro ao vivo).
 */
const staticHaloFailed = new WeakMap<HTMLElement, string>();

/** Volta ao filtro ao vivo: sem o canvas velho (o filtro o dilataria) e sem a marca de pronto. */
function dropStaticHalo(root: HTMLElement, halo: HTMLElement | null): void {
  halo?.querySelector('.halo-title__static')?.remove();
  delete root.dataset.haloStaticReady;
  staticHaloKeys.delete(root);
}

/**
 * O título que pode ter halo estático agora, com a caixa medida; `null` deixa o filtro ao vivo.
 * Sem suporte no meio da página (outro título viu o filtro não desenhar), o canvas que ficou seria
 * de uma chave velha, e o título volta ao filtro ao vivo. Sob `transform: scale` (sx, sy ≠ 1), o
 * desenho em px de layout não bateria com a tela, e também.
 */
function staticHaloTarget(root: HTMLElement) {
  if (!root.hasAttribute('data-halo-static')) {
    return null;
  }
  const halo = root.querySelector<HTMLElement>('.halo-title__halo');
  if (!canDrawStaticHalo()) {
    if (root.dataset.haloStaticReady) {
      dropStaticHalo(root, halo);
    }
    return null;
  }
  const fillEl = root.querySelector<HTMLElement>('.halo-title__fill');
  const frame = fillEl ? measureLayoutFrame(fillEl) : null;
  if (!halo || !fillEl || !frame) {
    return null;
  }
  if (Math.abs(frame.sx - 1) > 1e-3 || Math.abs(frame.sy - 1) > 1e-3) {
    dropStaticHalo(root, halo);
    return null;
  }
  return { halo, fillEl, frame };
}

/** Fração de pixel de tela em `v` (px de CSS), para alinhar o canvas à grade. */
const pixelFraction = (v: number, dpr: number) => (v * dpr - Math.floor(v * dpr)) / dpr;

/** Chave do desenho: tudo o que muda o canvas (caixa, grade, fonte, filtro, cor, texto, DPR). */
function staticHaloKey(root: HTMLElement, fillEl: HTMLElement, values: number[]): string {
  const color = getComputedStyle(root).getPropertyValue('--halo-color').trim();
  const fonts = [...fillEl.querySelectorAll('.dynamic-title__pixel, .dynamic-title__display')]
    .map((el) => getComputedStyle(el).fontFamily)
    .join(',');
  return [...values, color, fonts, fontLoadEpoch, fillEl.textContent ?? ''].join('|');
}

/**
 * Recusa o desenho e guarda a chave que falhou. Com glifos e sem crescimento, o navegador não
 * desenha o filtro SVG no canvas: nenhum título do documento vai conseguir, e o halo estático é
 * desligado de vez.
 */
function rejectStaticHalo(root: HTMLElement, halo: HTMLElement, key: string, glyphs: number): void {
  if (glyphs > 0) {
    staticHaloSupport = false;
  }
  dropStaticHalo(root, halo);
  staticHaloFailed.set(root, key);
}

/** Põe o canvas no `__halo`, um pixel do canvas por pixel de tela, no lugar do anterior. */
function placeStaticCanvas(
  halo: HTMLElement,
  raster: NonNullable<ReturnType<typeof rasterizeHaloCanvas>>,
  left: number,
  top: number,
  dpr: number
): void {
  const { canvas, cw, ch } = raster;
  canvas.className = 'halo-title__static';
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.left = `${left}px`;
  canvas.style.top = `${top}px`;
  canvas.style.width = `${cw / dpr}px`;
  canvas.style.height = `${ch / dpr}px`;
  const previous = halo.querySelector('.halo-title__static');
  if (previous) {
    previous.replaceWith(canvas);
  } else {
    halo.append(canvas);
  }
}

/**
 * Halo estático (`data-halo-static`, títulos das listas, #649): desenha o halo uma vez, pelo
 * mesmo filtro, num canvas no DPR do dispositivo e o mostra no lugar do filtro ao vivo. No hover
 * com `has-bg` os três halos da lista trocam de opacidade juntos; com o filtro ao vivo, a GPU
 * refazia o filtro de cada um a cada troca. Só redesenha quando caixa, posição na grade, fonte,
 * raio, blur, threshold, cor, texto, DPR ou fonte carregada (`fontLoadEpoch`) mudam. Sem suporte
 * ou sem canvas (falha ou caixa vazia), o filtro ao vivo continua valendo; uma falha só é tentada
 * de novo com outra chave.
 */
function syncStaticHalo(
  root: HTMLElement,
  fontSize: number,
  radius: number,
  std: number,
  threshold: number
) {
  const target = staticHaloTarget(root);
  if (!target) {
    return;
  }
  const { halo, fillEl, frame } = target;
  const dpr = window.devicePixelRatio || 1;
  // Canvas alinhado à grade de pixels no momento do desenho: a fração da posição do título vai
  // para dentro do desenho, e o navegador não reamostra o canvas (borda borrada). A folga também
  // é inteira em pixels de tela.
  const fx = pixelFraction(frame.left, dpr);
  const fy = pixelFraction(frame.top, dpr);
  const key = staticHaloKey(root, fillEl, [
    frame.width,
    frame.height,
    fx,
    fy,
    fontSize,
    radius,
    std,
    threshold,
    dpr,
  ]);
  if (staticHaloKeys.get(root) === key || staticHaloFailed.get(root) === key) {
    return;
  }
  const pad = Math.ceil((radius + 3 * std + HALO_FILTER_INK_EM * fontSize + 2) * dpr) / dpr;
  const snapped = { ...frame, left: frame.left - fx * frame.sx, top: frame.top - fy * frame.sy };
  const raster = rasterizeHaloCanvas(root, fillEl, snapped, pad, dpr, radius, std, true);
  const areas = raster ? haloFilterAreas(raster) : { glyphs: 0, drawn: 0 };
  if (!raster || !(areas.glyphs > 0 && areas.drawn > areas.glyphs)) {
    rejectStaticHalo(root, halo, key, areas.glyphs);
    return;
  }
  staticHaloFailed.delete(root);
  placeStaticCanvas(halo, raster, -pad - fx, -pad - fy, dpr);
  staticHaloKeys.set(root, key);
  root.dataset.haloStaticReady = 'true';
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

  const frame = measureLayoutFrame(fillEl);
  if (!frame) {
    path.setAttribute('d', '');
    return;
  }

  const pad = Math.ceil(radius + std * 4 + fontSize * popDashThicknessEm(root) + 8);
  const scale = Math.min(3, Math.max(2, Math.round(window.devicePixelRatio || 1) + 1));

  const raster = rasterizeHaloSilhouetteMask(root, fillEl, frame, pad, scale, radius, std);
  if (!raster) {
    path.setAttribute('d', '');
    return;
  }

  const { mask, cw, ch } = raster;
  const contour = extractOuterContour(mask, cw, ch);
  const simplified = smoothContour(
    simplifyContour(contour, Math.max(2, Math.round(scale * 1.5))),
    2
  );
  const d = pointsToPath(simplified, scale);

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

  syncFilterRegion(root, fontSize, radius, std);

  if (flood instanceof SVGFEFloodElement) {
    // O valor computado: o `--halo-color` pode ser `var(--nav-<chave>)` (#748), que só ele resolve.
    const color =
      getComputedStyle(root).getPropertyValue('--halo-color').trim() || DEFAULT_SITE_COLORS.about;
    flood.setAttribute('flood-color', color);
  }

  syncStaticHalo(root, fontSize, radius, std, t);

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
    __haloDprWatch?: boolean;
    __haloFontWatch?: boolean;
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

/**
 * Troca de DPR (zoom, outra tela): os halos estáticos são redesenhados no DPR novo. O
 * `matchMedia` só avisa a saída do DPR atual, então a escuta é refeita a cada troca. Uma vez por
 * documento: sobrevive às View Transitions.
 */
function watchDevicePixelRatio(): void {
  if (window.__haloDprWatch) {
    return;
  }
  window.__haloDprWatch = true;
  const arm = () => {
    matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`).addEventListener(
      'change',
      () => {
        syncAllHaloTitles();
        arm();
      },
      { once: true }
    );
  };
  arm();
}

/** Nome de família de fonte comparável: sem aspas, sem espaços nas pontas, em minúsculas. */
const familyName = (family: string) =>
  family
    .trim()
    .replace(/^["']|["']$/g, '')
    .toLowerCase();

/**
 * Fonte carregada depois do desenho: se for uma família dos títulos estáticos, a chave muda e eles
 * são redesenhados. Uma vez por documento.
 */
function watchFontLoads(): void {
  if (window.__haloFontWatch || !document.fonts) {
    return;
  }
  window.__haloFontWatch = true;
  document.fonts.addEventListener('loadingdone', (event) => {
    const loaded = new Set(
      ((event as FontFaceSetLoadEvent).fontfaces ?? []).map((face) => familyName(face.family))
    );
    const used = document.querySelectorAll(
      '[data-halo-static] .dynamic-title__pixel, [data-halo-static] .dynamic-title__display'
    );
    const relevant = [...used].some((el) =>
      getComputedStyle(el)
        .fontFamily.split(',')
        .some((family) => loaded.has(familyName(family)))
    );
    if (relevant) {
      fontLoadEpoch++;
    }
    syncAllHaloTitles();
  });
}

export function initHaloTitles(): void {
  watchDevicePixelRatio();
  watchFontLoads();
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
