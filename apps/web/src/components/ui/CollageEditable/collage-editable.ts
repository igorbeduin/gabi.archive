/**
 * CollageEditable runtime — drag + config-driven controls + Save / dump-all.
 *
 * Capabilities come from `data-collage-config` (JSON CollageEditorConfig).
 * Dump includes only `id`, `x`, `y` and fields present in that config.
 *
 * Editor chrome is **not** in the Astro SSR markup (render bypass). Controls
 * are mounted from config on first `initCollageEditable` (debug on).
 * Public playground (`mode: 'play'`) binds drag/rotate/stack without chrome.
 * Used on the Home landing stage (no persist). Optional `persistKey` writes the
 * layout to localStorage. `/colagens` uses Drag/Rotate/ResizeComposition instead.
 */

import { syncHaloTitle } from '../../../lib/halo-title';
import { HOME_NAV_GAP_REM } from '../../../lib/home-nav-gap';
import { homePerfTimeSync } from '../../../lib/home-perf';
import type {
  CollageEditorConfig,
  CollageFontWeight,
  CollageTextSize,
  CollageTitleSize,
} from './collage-editable-config';
import {
  COLLAGE_FONT_WEIGHTS,
  COLLAGE_TEXT_SIZES,
  COLLAGE_TITLE_SIZES,
} from './collage-editable-config';
import {
  HOME_COLLAGE_DEFAULT_ITEMS,
  HOME_COLLAGE_STORAGE_KEY,
  mergeAndWriteHomeCollagePersist,
  readHomeCollagePersist,
} from './collage-home-persist';
import {
  type CollagePlayPersistV1,
  clearCollagePlayPersist,
  PLAY_PERSIST_DEBOUNCE_MS,
  readCollagePlayPersist,
  writeCollagePlayPersist,
} from './collage-play-persist';

const TITLE_SIZE_CLASS_RE = /\bdynamic-title--[a-z0-9-]+\b/g;

export type {
  CollageEditorConfig,
  CollageFontWeight,
  CollageNumberControl,
  CollageSelectControl,
  CollageTextSize,
  CollageTitleSize,
} from './collage-editable-config';
export {
  COLLAGE_FONT_WEIGHTS,
  COLLAGE_HINT_CONFIG,
  COLLAGE_IMAGE_CONFIG,
  COLLAGE_NAV_CONFIG,
  COLLAGE_SECTION_CONFIG,
  COLLAGE_STAGE_SECTION_CONFIG,
  COLLAGE_TEXT_SIZES,
  COLLAGE_TITLE_SIZES,
  collageConfig,
} from './collage-editable-config';
export {
  clearHomeCollagePersist,
  HOME_COLLAGE_DEFAULT_ITEMS,
  HOME_COLLAGE_STORAGE_KEY,
  HOME_SECTION_DEFAULTS,
  HOME_SECTION_IDS,
  mergeHomeCollageItems,
  mergeHomeSections,
  mergeHomeTexts,
  parseHomeCollagePersist,
  TEXT_COMPOSITION_DEFAULT_HINT_TEXT,
  TEXT_COMPOSITION_FONT_FAMILIES,
  TEXT_COMPOSITION_HINT_DEFAULT,
  TEXT_COMPOSITION_MAX_CHARS,
} from './collage-home-persist';
export {
  COLAGENS_STORAGE_KEY,
  PLAY_PERSIST_DEBOUNCE_MS,
  parseCollagePlayPersist,
} from './collage-play-persist';

export type CollageItemParams = {
  id: string;
  x: number;
  y: number;
  scale?: number;
  rotation?: number;
  /** Inline or computed stack layer (play HUD / Save). */
  z?: number;
  gap?: number;
  size?: CollageTitleSize;
  textSize?: CollageTextSize;
  fontWeight?: CollageFontWeight;
};

/** `debug` = editor chrome (Save/inputs). `play` = public drag/rotate/stack (no Save/inputs). */
export type CollageEditableMode = 'debug' | 'play';

export type InitCollageEditableOptions = {
  mode?: CollageEditableMode;
  /**
   * localStorage key. Play mode only: restore on init, save on pointerup.
   * Namespaced by the caller (`gabi:colagens`).
   */
  persistKey?: string;
};

type PersistHooks = {
  commit: (when: 'now' | 'soon') => void;
};

type ItemOrigin = {
  left: string;
  top: string;
  right: string;
  bottom: string;
  margin: string;
  position: string;
  zIndex: string;
  rotationAttr: string | null;
  rotation: number;
};

type CollageOrigin = {
  order: HTMLElement[];
  stackTop: string | undefined;
};

type ItemState = {
  x: number;
  y: number;
  scale: number;
  rotation: number;
  gap: number;
  size: CollageTitleSize;
  textSize: CollageTextSize;
  fontWeight: CollageFontWeight;
  config: CollageEditorConfig;
  positioned: boolean;
};

const Z_INDEX_MIN = 0;
const Z_INDEX_MAX = 999;
const Z_INDEX_STEP = 1;
const Z_INDEX_DEFAULT = 20;
const POSITION_STEP = 1;
const INSPECTOR_GAP_PX = 8;

const INSPECTOR_GROUP_LABELS = {
  position: 'Posição',
  transform: 'Transform',
  stack: 'Stack',
} as const;

const PLAY_HUD_LABELS = {
  drag: 'Drag',
  positionX: 'X',
  positionY: 'Y',
  rotation: 'Rotação',
  scale: 'Escala',
  zIndex: 'Z-index',
} as const;

const CONTROL_LABELS: Record<string, string> = {
  rotation: 'Ângulo',
  scale: 'Escala',
  gap: 'Espaço',
  size: 'Tamanho',
  textSize: 'Texto',
  fontWeight: 'Peso',
};

const states = new WeakMap<HTMLElement, ItemState>();
const boundCleanups = new WeakMap<HTMLElement, () => void>();
const itemOrigins = new WeakMap<HTMLElement, ItemOrigin>();
const collageOrigins = new WeakMap<HTMLElement, CollageOrigin>();

function round(n: number, digits = 2): number {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}

function parseControlNumber(raw: string, fallback: number): number {
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

function parseTitleSize(raw: string | undefined, fallback: CollageTitleSize): CollageTitleSize {
  if (raw && (COLLAGE_TITLE_SIZES as readonly string[]).includes(raw)) {
    return raw as CollageTitleSize;
  }
  return fallback;
}

function parseTextSize(raw: string | undefined, fallback: CollageTextSize): CollageTextSize {
  if (raw && (COLLAGE_TEXT_SIZES as readonly string[]).includes(raw)) {
    return raw as CollageTextSize;
  }
  return fallback;
}

function parseFontWeight(raw: string | undefined, fallback: CollageFontWeight): CollageFontWeight {
  if (raw && (COLLAGE_FONT_WEIGHTS as readonly string[]).includes(raw)) {
    return raw as CollageFontWeight;
  }
  return fallback;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseNumberControl(
  raw: unknown,
  fallback: { min: number; max?: number; step: number; default: number }
): CollageEditorConfig['scale'] {
  if (!isRecord(raw)) {
    return { ...fallback };
  }
  const min = typeof raw.min === 'number' ? raw.min : fallback.min;
  const max =
    typeof raw.max === 'number' ? raw.max : fallback.max !== undefined ? fallback.max : undefined;
  const step = typeof raw.step === 'number' ? raw.step : fallback.step;
  const def =
    typeof raw.default === 'number'
      ? raw.default
      : typeof fallback.default === 'number'
        ? fallback.default
        : undefined;
  return max !== undefined ? { min, max, step, default: def } : { min, step, default: def };
}

function parseSelectControl(
  raw: unknown,
  fallbackOptions: readonly string[],
  fallbackDefault: string
): CollageEditorConfig['size'] {
  if (!isRecord(raw)) {
    return { options: fallbackOptions, default: fallbackDefault };
  }
  const options = Array.isArray(raw.options)
    ? raw.options.filter((o): o is string => typeof o === 'string')
    : [...fallbackOptions];
  const def = typeof raw.default === 'string' ? raw.default : fallbackDefault;
  return { options: options.length > 0 ? options : fallbackOptions, default: def };
}

function readConfig(el: HTMLElement): CollageEditorConfig {
  const raw = el.dataset.collageConfig;
  if (!raw) {
    return { drag: true };
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) {
      return { drag: true };
    }
    const config: CollageEditorConfig = {};
    if (parsed.drag === true || parsed.drag === false) {
      config.drag = parsed.drag;
    }
    if ('scale' in parsed) {
      config.scale = parseNumberControl(parsed.scale, {
        min: 0.2,
        step: 0.01,
        default: 1,
      });
    }
    if ('rotation' in parsed) {
      config.rotation = parseNumberControl(parsed.rotation, {
        min: -180,
        max: 180,
        step: 1,
        default: 0,
      });
    }
    if ('gap' in parsed) {
      config.gap = parseNumberControl(parsed.gap, {
        min: 0,
        max: 5,
        step: 0.05,
        default: HOME_NAV_GAP_REM,
      });
    }
    if ('size' in parsed) {
      config.size = parseSelectControl(parsed.size, COLLAGE_TITLE_SIZES, 'xl');
    }
    if ('textSize' in parsed) {
      config.textSize = parseSelectControl(parsed.textSize, COLLAGE_TEXT_SIZES, 'xs');
    }
    if ('fontWeight' in parsed) {
      config.fontWeight = parseSelectControl(parsed.fontWeight, COLLAGE_FONT_WEIGHTS, 'regular');
    }
    return config;
  } catch {
    return { drag: true };
  }
}

function hasTransform(config: CollageEditorConfig): boolean {
  return Boolean(config.scale || config.rotation);
}

function hasNavTypography(config: CollageEditorConfig): boolean {
  return Boolean(config.gap || config.size);
}

function hasHintTypography(config: CollageEditorConfig): boolean {
  return Boolean(config.textSize || config.fontWeight);
}

function getState(el: HTMLElement): ItemState {
  let state = states.get(el);
  if (!state) {
    const config = readConfig(el);
    const rotation = Number(el.dataset.rotation ?? config.rotation?.default ?? 0);
    const scale = Number(el.dataset.scale ?? config.scale?.default ?? 1);
    const gap = Number(el.dataset.gap ?? config.gap?.default ?? HOME_NAV_GAP_REM);
    state = {
      x: 0,
      y: 0,
      scale: Number.isFinite(scale) ? scale : 1,
      rotation: Number.isFinite(rotation) ? rotation : 0,
      gap: Number.isFinite(gap) ? gap : HOME_NAV_GAP_REM,
      size: parseTitleSize(
        el.dataset.size ?? config.size?.default,
        parseTitleSize(config.size?.default, 'xl')
      ),
      textSize: parseTextSize(
        el.dataset.textSize ?? config.textSize?.default,
        parseTextSize(config.textSize?.default, 'xs')
      ),
      fontWeight: parseFontWeight(
        el.dataset.fontWeight ?? config.fontWeight?.default,
        parseFontWeight(config.fontWeight?.default, 'regular')
      ),
      config,
      positioned: false,
    };
    states.set(el, state);
  }
  return state;
}

function applyLockedPosition(el: HTMLElement, collage: HTMLElement, state: ItemState) {
  // Hint / nav vivem no footer; ao editar, sobem para `.collage` para
  // left/top no mesmo sistema do dump.
  if (el.parentElement !== collage) {
    collage.appendChild(el);
  }

  el.style.position = 'absolute';
  el.style.left = `${state.x}px`;
  el.style.top = `${state.y}px`;
  el.style.right = 'auto';
  el.style.bottom = 'auto';
  el.style.margin = '0';
}

/**
 * Px de tela por px de layout da colagem. Um ancestral com `transform: scale` (a Home encolhe para
 * caber na janela, #330) faz o `getBoundingClientRect` e o `clientX/Y` virem em px de tela, e a
 * posição das peças é em px de layout: divida por isto. Sem escala, 1.
 */
export function collageScale(collage: HTMLElement): number {
  const layoutWidth = collage.offsetWidth;
  if (!(layoutWidth > 0)) {
    return 1;
  }
  const scale = collage.getBoundingClientRect().width / layoutWidth;
  return Number.isFinite(scale) && scale > 0 ? scale : 1;
}

function ensurePixelPosition(el: HTMLElement, collage: HTMLElement, state: ItemState) {
  if (state.positioned) {
    return;
  }

  const collageRect = collage.getBoundingClientRect();
  const rect = el.getBoundingClientRect();
  const scale = collageScale(collage);
  state.x = (rect.left - collageRect.left) / scale;
  state.y = (rect.top - collageRect.top) / scale;
  state.positioned = true;
  applyLockedPosition(el, collage, state);
}

function captureItemOrigin(el: HTMLElement) {
  if (itemOrigins.has(el)) {
    return;
  }
  const state = getState(el);
  itemOrigins.set(el, {
    left: el.style.left,
    top: el.style.top,
    right: el.style.right,
    bottom: el.style.bottom,
    margin: el.style.margin,
    position: el.style.position,
    zIndex: getCollageStackLayer(el).style.zIndex,
    rotationAttr: el.getAttribute('data-rotation'),
    rotation: state.rotation,
  });
}

function captureCollageOrigin(collage: HTMLElement, items: HTMLElement[]) {
  if (collageOrigins.has(collage)) {
    return;
  }
  collageOrigins.set(collage, {
    order: [...items],
    stackTop: collage.dataset.collageStackTop,
  });
}

function navRoot(el: HTMLElement): HTMLElement {
  return el.querySelector<HTMLElement>('.collage__nav') ?? el;
}

function applyNavTypography(el: HTMLElement, state: ItemState) {
  const nav = navRoot(el);
  if (state.config.gap) {
    nav.style.setProperty('--nav-gap', `${state.gap}rem`);
  }
  if (state.config.size) {
    nav.dataset.navSize = state.size;

    for (const title of nav.querySelectorAll<HTMLElement>('.dynamic-title')) {
      title.className = title.className
        .replace(TITLE_SIZE_CLASS_RE, '')
        .replace(/\s+/g, ' ')
        .trim();
      title.classList.add(`dynamic-title--${state.size}`);
    }

    // Halo radius depende do font-size — re-sincroniza após trocar o token.
    for (const halo of nav.querySelectorAll<HTMLElement>('[data-halo-title]')) {
      syncHaloTitle(halo);
    }
  }
}

function applyHintTypography(el: HTMLElement, state: ItemState) {
  if (state.config.textSize) {
    el.dataset.textSize = state.textSize;
  }
  if (state.config.fontWeight) {
    el.dataset.fontWeight = state.fontWeight;
  }
}

function getCollageVisual(el: HTMLElement): HTMLElement | null {
  return el.querySelector<HTMLElement>('.collage-editable__visual');
}

/** Artwork layer — controlled z-index lives here so HUD can escape the piece stack. */
function getCollageStackLayer(el: HTMLElement): HTMLElement {
  return getCollageVisual(el) ?? el;
}

function applyVisual(el: HTMLElement, state: ItemState) {
  const visual = getCollageVisual(el);
  const { config } = state;

  if (hasTransform(config) && visual) {
    const rotation = config.rotation ? state.rotation : 0;
    const scale = config.scale ? state.scale : 1;
    visual.style.transform = `rotate(${rotation}deg) scale(${scale})`;
  } else if (visual && hasNavTypography(config)) {
    visual.style.transform = '';
  }

  if (hasNavTypography(config)) {
    applyNavTypography(el, state);
  }

  if (hasHintTypography(config)) {
    applyHintTypography(el, state);
  }

  // Só grava left/top depois de capturar a posição real (senão o main flex
  // child colapsa em 0,0).
  if (state.positioned) {
    el.style.left = `${state.x}px`;
    el.style.top = `${state.y}px`;
  }
}

function toParams(el: HTMLElement, state: ItemState, x: number, y: number): CollageItemParams {
  const id = el.dataset.collageEditorItem ?? 'unknown';
  const { config } = state;
  const base: CollageItemParams = {
    id,
    x: round(x),
    y: round(y),
  };

  if (config.scale) {
    base.scale = round(state.scale);
  }
  if (config.rotation) {
    base.rotation = round(state.rotation, 1);
  }
  if (config.gap) {
    base.gap = round(state.gap);
  }
  if (config.size) {
    base.size = state.size;
  }
  if (config.textSize) {
    base.textSize = state.textSize;
  }
  if (config.fontWeight) {
    base.fontWeight = state.fontWeight;
  }

  base.z = readCollageItemZ(el);

  return base;
}

/** Effective stack layer for an item (inline z-index, else computed, else default). */
export function readCollageItemZ(el: HTMLElement): number {
  const layer = getCollageStackLayer(el);
  const inline = layer.style.zIndex || el.style.zIndex;
  const parsedInline = Number.parseInt(inline || '', 10);
  if (Number.isFinite(parsedInline) && inline !== '') {
    return parsedInline;
  }
  if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
    const computed = window.getComputedStyle(layer).zIndex;
    if (computed !== 'auto') {
      const parsed = Number.parseInt(computed, 10);
      if (Number.isFinite(parsed)) {
        return parsed;
      }
    }
  }
  return Z_INDEX_DEFAULT;
}

function setCollageItemZIndex(el: HTMLElement, collage: HTMLElement, z: number): number {
  const clamped = clampNumber(Math.round(z), Z_INDEX_MIN, Z_INDEX_MAX);
  const layer = getCollageStackLayer(el);
  layer.style.zIndex = String(clamped);
  // Keep the wrapper out of the stack so HUD z-index can sit above sibling pieces.
  if (layer !== el) {
    el.style.zIndex = '';
  }
  const stackTop = Number.parseInt(collage.dataset.collageStackTop ?? String(Z_INDEX_DEFAULT), 10);
  if (clamped > stackTop) {
    collage.dataset.collageStackTop = String(clamped);
  }
  return clamped;
}

/** Apply z-index and reorder siblings so DOM order matches stack layers. */
export function applyCollageItemZIndex(el: HTMLElement, collage: HTMLElement, z: number): void {
  const clamped = setCollageItemZIndex(el, collage, z);
  reorderCollageStack(collage);
  const zInput = chromeQuery<HTMLInputElement>(el, '[data-collage-z-input]');
  if (zInput) {
    syncZIndexPlayInput(zInput, clamped);
  }
}

export function reorderCollageStack(collage: HTMLElement): void {
  const items = [...collage.querySelectorAll<HTMLElement>('[data-collage-editor-item]')];
  const ranked = items
    .map((item) => ({ el: item, z: readCollageItemZ(item) }))
    .sort((a, b) => a.z - b.z);
  for (const { el } of ranked) {
    collage.appendChild(el);
  }
  const maxZ = Math.max(...ranked.map((entry) => entry.z), Z_INDEX_DEFAULT);
  collage.dataset.collageStackTop = String(maxZ);
}

export function readCollageItemParams(
  el: HTMLElement,
  collage?: HTMLElement | null
): CollageItemParams {
  const state = getState(el);

  // Antes do primeiro drag, reporta o bounding box atual relativo à colagem.
  if (!state.positioned && collage) {
    const collageRect = collage.getBoundingClientRect();
    const rect = el.getBoundingClientRect();
    const scale = collageScale(collage);
    return toParams(
      el,
      state,
      (rect.left - collageRect.left) / scale,
      (rect.top - collageRect.top) / scale
    );
  }

  return toParams(el, state, state.x, state.y);
}

export function readAllCollageItemParams(root: ParentNode = document): CollageItemParams[] {
  const collage = findCollage(root);
  const scope: ParentNode = collage ?? root;
  return [...scope.querySelectorAll<HTMLElement>('[data-collage-editor-item]')].map((el) =>
    readCollageItemParams(el, collage)
  );
}

/** Apply dump params to a single collage item (position, transform, typography). */
export function applyCollageItemParams(collage: HTMLElement, params: CollageItemParams): void {
  const el = collage.querySelector<HTMLElement>(`[data-collage-editor-item="${params.id}"]`);
  if (!el) {
    return;
  }
  const state = getState(el);
  const { config } = state;

  state.x = params.x;
  state.y = params.y;
  state.positioned = true;
  applyLockedPosition(el, collage, state);

  if (params.rotation !== undefined && config.rotation) {
    applyRotation(el, state, params.rotation);
  }
  if (params.scale !== undefined && config.scale) {
    applyScale(el, state, params.scale);
  }
  if (params.gap !== undefined && config.gap) {
    state.gap = params.gap;
    el.dataset.gap = String(params.gap);
  }
  if (params.size !== undefined && config.size) {
    state.size = parseTitleSize(params.size, state.size);
    el.dataset.size = state.size;
  }
  if (params.textSize !== undefined && config.textSize) {
    state.textSize = parseTextSize(params.textSize, state.textSize);
    el.dataset.textSize = state.textSize;
  }
  if (params.fontWeight !== undefined && config.fontWeight) {
    state.fontWeight = parseFontWeight(params.fontWeight, state.fontWeight);
    el.dataset.fontWeight = state.fontWeight;
  }
  if (params.z !== undefined) {
    setCollageItemZIndex(el, collage, params.z);
    const zInput = chromeQuery<HTMLInputElement>(el, '[data-collage-z-input]');
    if (zInput) {
      syncZIndexPlayInput(zInput, readCollageItemZ(el));
    }
  }
  const xInput = chromeQuery<HTMLInputElement>(el, '[data-collage-x-input]');
  const yInput = chromeQuery<HTMLInputElement>(el, '[data-collage-y-input]');
  if (xInput && yInput) {
    syncPositionPlayInputs(xInput, yInput, el, collage);
  }
  applyVisual(el, state);
}

export function applyAllCollageItemParams(
  collage: HTMLElement,
  paramsList: CollageItemParams[]
): void {
  for (const params of paramsList) {
    applyCollageItemParams(collage, params);
  }
  reorderCollageStack(collage);
}

/** Restore Home collage layout from localStorage, or build-time defaults. */
export function loadHomeCollageLayout(
  root: ParentNode = document,
  key: string = HOME_COLLAGE_STORAGE_KEY
): boolean {
  const collage = findCollage(root);
  if (!collage) {
    return false;
  }
  const stored = readHomeCollagePersist(key);
  const items =
    stored && Object.keys(stored.items).length > 0
      ? Object.values(stored.items)
      : Object.values(HOME_COLLAGE_DEFAULT_ITEMS);
  applyAllCollageItemParams(collage, items);
  placeAllCollageInspectors(collage);
  return true;
}

/** Persist current Home collage dump params (merge by id). */
export function saveHomeCollageLayout(
  root: ParentNode = document,
  key: string = HOME_COLLAGE_STORAGE_KEY
): void {
  const collage = findCollage(root);
  if (!collage) {
    return;
  }
  mergeAndWriteHomeCollagePersist(key, readAllCollageItemParams(collage));
}

/** Persist a single Home collage item (merge by id; other ids unchanged). */
export function saveHomeCollageItem(
  root: ParentNode = document,
  id: string,
  key: string = HOME_COLLAGE_STORAGE_KEY
): void {
  const collage = findCollage(root);
  if (!collage) {
    return;
  }
  const el = collage.querySelector<HTMLElement>(`[data-collage-editor-item="${id}"]`);
  if (!el) {
    return;
  }
  mergeAndWriteHomeCollagePersist(key, [readCollageItemParams(el, collage)]);
}

function appendNumberField(
  controls: HTMLElement,
  id: string,
  key: 'rotation' | 'scale' | 'gap',
  ctrl: { min: number; max?: number; step: number; default?: number },
  value: number
) {
  const label = document.createElement('label');
  label.className = 'collage-editable__field';

  const span = document.createElement('span');
  span.textContent = CONTROL_LABELS[key];
  label.appendChild(span);

  const input = document.createElement('input');
  input.type = 'number';
  input.min = String(ctrl.min);
  if (ctrl.max !== undefined) {
    input.max = String(ctrl.max);
  }
  input.step = String(ctrl.step);
  input.value = String(value);
  input.dataset.collageControl = key;
  input.setAttribute('aria-label', `${CONTROL_LABELS[key]} — ${id}`);
  label.appendChild(input);

  controls.appendChild(label);
}

function appendSelectField(
  controls: HTMLElement,
  id: string,
  key: 'size' | 'textSize' | 'fontWeight',
  ctrl: { options: readonly string[]; default?: string },
  value: string
) {
  const label = document.createElement('label');
  label.className = 'collage-editable__field';

  const span = document.createElement('span');
  span.textContent = CONTROL_LABELS[key];
  label.appendChild(span);

  const select = document.createElement('select');
  select.dataset.collageControl = key;
  select.setAttribute('aria-label', `${CONTROL_LABELS[key]} — ${id}`);
  for (const opt of ctrl.options) {
    const option = document.createElement('option');
    option.value = opt;
    option.textContent = opt;
    if (opt === value) {
      option.selected = true;
    }
    select.appendChild(option);
  }
  label.appendChild(select);

  controls.appendChild(label);
}

/**
 * Mount editor chrome from `data-collage-config` when missing (SSR bypass).
 * Idempotent — returns the existing panel if already present.
 */
export function ensureCollageControls(el: HTMLElement, state = getState(el)): HTMLElement {
  const existing = el.querySelector<HTMLElement>('[data-collage-controls]');
  if (existing) {
    return existing;
  }

  const id = el.dataset.collageEditorItem ?? 'unknown';
  const { config } = state;
  const controls = document.createElement('div');
  controls.className = 'collage-editable__controls';
  controls.dataset.collageControls = '';
  controls.hidden = true;

  if (config.rotation) {
    appendNumberField(controls, id, 'rotation', config.rotation, state.rotation);
  }
  if (config.scale) {
    appendNumberField(controls, id, 'scale', config.scale, state.scale);
  }
  if (config.gap) {
    appendNumberField(controls, id, 'gap', config.gap, state.gap);
  }
  if (config.size) {
    appendSelectField(controls, id, 'size', config.size, state.size);
  }
  if (config.textSize) {
    appendSelectField(controls, id, 'textSize', config.textSize, state.textSize);
  }
  if (config.fontWeight) {
    appendSelectField(controls, id, 'fontWeight', config.fontWeight, state.fontWeight);
  }

  const saveBtn = document.createElement('button');
  saveBtn.type = 'button';
  saveBtn.className = 'collage-editable__save';
  saveBtn.dataset.collageSave = '';
  saveBtn.textContent = 'Save';
  controls.appendChild(saveBtn);

  el.appendChild(controls);
  return controls;
}

function findCollage(root: ParentNode): HTMLElement | null {
  if (root instanceof HTMLElement && root.classList.contains('collage')) {
    return root;
  }
  return root.querySelector<HTMLElement>('.collage');
}

function clampNumber(n: number, min: number, max?: number): number {
  const floored = Math.max(min, n);
  return max !== undefined ? Math.min(max, floored) : floored;
}

function wrapRotation(deg: number): number {
  let r = deg % 360;
  if (r > 180) {
    r -= 360;
  }
  if (r < -180) {
    r += 360;
  }
  return r;
}

function pointerAngleDeg(el: HTMLElement, clientX: number, clientY: number): number {
  const visual = getCollageVisual(el) ?? el;
  const rect = visual.getBoundingClientRect();
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  return (Math.atan2(clientY - cy, clientX - cx) * 180) / Math.PI;
}

function bringToFront(el: HTMLElement, collage: HTMLElement) {
  const current = Number.parseInt(collage.dataset.collageStackTop ?? '20', 10);
  const next = Number.isFinite(current) ? current + 1 : 21;
  collage.dataset.collageStackTop = String(next);
  setCollageItemZIndex(el, collage, next);
  collage.appendChild(el);
  const zInput = chromeQuery<HTMLInputElement>(el, '[data-collage-z-input]');
  if (zInput) {
    syncZIndexPlayInput(zInput, next);
  }
}

function syncRotationPlayInput(input: HTMLInputElement, state: ItemState) {
  input.value = String(round(state.rotation, 1));
}

function applyRotation(el: HTMLElement, state: ItemState, next: number) {
  const { rotation } = state.config;
  if (!rotation) {
    return;
  }
  state.rotation = clampNumber(wrapRotation(next), rotation.min, rotation.max);
  el.dataset.rotation = String(state.rotation);
  applyVisual(el, state);
  const rotPlayInput = chromeQuery<HTMLInputElement>(el, '[data-collage-rotation-input]');
  if (rotPlayInput) {
    syncRotationPlayInput(rotPlayInput, state);
  }
}

function applyScale(el: HTMLElement, state: ItemState, next: number) {
  const { scale } = state.config;
  if (!scale) {
    return;
  }
  state.scale = clampNumber(round(next), scale.min, scale.max);
  el.dataset.scale = String(state.scale);
  applyVisual(el, state);
}

type ScaleChrome = {
  root: HTMLElement;
  inc: HTMLButtonElement;
  input: HTMLInputElement;
  dec: HTMLButtonElement;
};

function syncScalePlayInput(input: HTMLInputElement, state: ItemState) {
  input.value = String(round(state.scale));
}

function findInspector(el: HTMLElement): HTMLElement | null {
  const id = el.dataset.collageEditorItem;
  const collage = el.closest<HTMLElement>('.collage');
  if (id && collage) {
    const onStage = collage.querySelector<HTMLElement>(`[data-collage-inspector="${id}"]`);
    if (onStage) {
      return onStage;
    }
  }
  return el.querySelector<HTMLElement>('[data-collage-inspector]');
}

function chromeQuery<T extends HTMLElement>(el: HTMLElement, selector: string): T | null {
  return findInspector(el)?.querySelector<T>(selector) ?? el.querySelector<T>(selector);
}

function syncInspectorEditing(el: HTMLElement): void {
  const inspector = findInspector(el);
  if (!inspector) {
    return;
  }
  if (el.dataset.collageEditing === 'true') {
    inspector.dataset.collageEditing = 'true';
  } else {
    delete inspector.dataset.collageEditing;
  }
}

function syncInspectorMotion(el: HTMLElement): void {
  const inspector = findInspector(el);
  if (!inspector) {
    return;
  }
  inspector.classList.toggle('is-dragging', el.classList.contains('is-dragging'));
  inspector.classList.toggle('is-rotating', el.classList.contains('is-rotating'));
}

function inspectorGroup(
  el: HTMLElement,
  key: 'position' | 'transform' | 'stack' | 'actions'
): HTMLElement {
  const inspector = ensureInspector(el);
  const existing = inspector.querySelector<HTMLElement>(`[data-collage-inspector-group="${key}"]`);
  if (existing) {
    return existing;
  }
  throw new Error(`missing inspector group ${key}`);
}

function ensureInspector(el: HTMLElement): HTMLElement {
  let inspector = findInspector(el);
  if (!inspector) {
    inspector = document.createElement('div');
    inspector.className = 'collage-editable__inspector';

    for (const key of ['position', 'transform', 'stack'] as const) {
      const group = document.createElement('div');
      group.className = 'collage-editable__inspector-group';
      group.dataset.collageInspectorGroup = key;
      const heading = document.createElement('span');
      heading.className = 'collage-editable__inspector-heading';
      heading.textContent = INSPECTOR_GROUP_LABELS[key];
      group.appendChild(heading);
      inspector.appendChild(group);
    }

    const actions = document.createElement('div');
    actions.className = 'collage-editable__inspector-group collage-editable__inspector-actions';
    actions.dataset.collageInspectorGroup = 'actions';
    inspector.appendChild(actions);
  }

  inspector.dataset.collageInspector = el.dataset.collageEditorItem ?? '';
  syncInspectorEditing(el);
  const host = el.closest<HTMLElement>('.collage') ?? el;
  if (inspector.parentElement !== host) {
    host.appendChild(inspector);
  }
  return inspector;
}

/** Park the inspector card beside the piece, flipping if it would leave the stage. */
export function placeCollageInspector(el: HTMLElement, collage?: HTMLElement | null): void {
  const inspector = findInspector(el);
  const stage = collage ?? el.closest<HTMLElement>('[data-home-collage-stage], .collage');
  if (!inspector || !stage) {
    return;
  }

  const item = el.getBoundingClientRect();
  const stageBox = stage.getBoundingClientRect();
  const card = inspector.getBoundingClientRect();
  const width = card.width > 0 ? card.width : 176;
  const height = card.height > 0 ? card.height : 48;

  const candidates = [
    { left: item.right + INSPECTOR_GAP_PX, top: item.top },
    { left: item.left - INSPECTOR_GAP_PX - width, top: item.top },
    { left: item.left, top: item.bottom + INSPECTOR_GAP_PX },
    { left: item.left, top: item.top - INSPECTOR_GAP_PX - height },
  ];

  const fits = (point: { left: number; top: number }) =>
    point.left >= stageBox.left &&
    point.left + width <= stageBox.right &&
    point.top >= stageBox.top &&
    point.top + height <= stageBox.bottom;

  const chosen = candidates.find(fits) ?? {
    left: Math.min(
      Math.max(candidates[0].left, stageBox.left),
      Math.max(stageBox.left, stageBox.right - width)
    ),
    top: Math.min(
      Math.max(candidates[0].top, stageBox.top),
      Math.max(stageBox.top, stageBox.bottom - height)
    ),
  };

  const scale = collageScale(stage);
  inspector.style.left = `${(chosen.left - stageBox.left) / scale}px`;
  inspector.style.top = `${(chosen.top - stageBox.top) / scale}px`;
}

function placeAllCollageInspectors(collage: HTMLElement): void {
  for (const item of collage.querySelectorAll<HTMLElement>('[data-collage-editor-item]')) {
    placeCollageInspector(item, collage);
  }
}

function ensurePlayHudRoot(el: HTMLElement): HTMLElement {
  let root = chromeQuery<HTMLElement>(el, '[data-collage-play-hud]');
  if (!root) {
    root = document.createElement('div');
    root.className = 'collage-editable__play-hud';
    root.dataset.collagePlayHud = '';
    inspectorGroup(el, 'transform').appendChild(root);
  }
  return root;
}

type PositionAxisChrome = {
  root: HTMLElement;
  inc: HTMLButtonElement;
  input: HTMLInputElement;
  dec: HTMLButtonElement;
};

type PositionHud = {
  root: HTMLElement;
  x: PositionAxisChrome;
  y: PositionAxisChrome;
};

function syncPositionPlayInputs(
  xInput: HTMLInputElement,
  yInput: HTMLInputElement,
  el: HTMLElement,
  collage: HTMLElement
) {
  const { x, y } = readCollageItemParams(el, collage);
  xInput.value = String(x);
  yInput.value = String(y);
}

function applyPosition(
  el: HTMLElement,
  collage: HTMLElement,
  state: ItemState,
  x: number,
  y: number,
  positionHud?: PositionHud | null
) {
  state.x = round(x);
  state.y = round(y);
  state.positioned = true;
  applyLockedPosition(el, collage, state);
  applyVisual(el, state);
  if (positionHud) {
    syncPositionPlayInputs(positionHud.x.input, positionHud.y.input, el, collage);
  }
  placeCollageInspector(el, collage);
}

function resolvePositionAxisChrome(
  root: HTMLElement,
  axis: 'x' | 'y',
  label: string
): PositionAxisChrome {
  const chromeRoot = root.querySelector<HTMLElement>(
    axis === 'x' ? '[data-collage-x-chrome]' : '[data-collage-y-chrome]'
  );
  const inc = chromeRoot?.querySelector<HTMLButtonElement>(
    axis === 'x' ? '[data-collage-x-inc]' : '[data-collage-y-inc]'
  );
  const input = chromeRoot?.querySelector<HTMLInputElement>(
    axis === 'x' ? '[data-collage-x-input]' : '[data-collage-y-input]'
  );
  const dec = chromeRoot?.querySelector<HTMLButtonElement>(
    axis === 'x' ? '[data-collage-x-dec]' : '[data-collage-y-dec]'
  );
  if (!chromeRoot || !inc || !input || !dec) {
    throw new Error(`incomplete position ${axis} chrome`);
  }
  appendHudLabel(chromeRoot, label);
  return { root: chromeRoot, inc, input, dec };
}

function createPositionAxisChrome(axis: 'x' | 'y', id: string, label: string): PositionAxisChrome {
  const root = document.createElement('div');
  root.className = `collage-editable__hud-group collage-editable__position-${axis}`;
  if (axis === 'x') {
    root.dataset.collageXChrome = '';
  } else {
    root.dataset.collageYChrome = '';
  }
  appendHudLabel(root, label);

  const inc = document.createElement('button');
  inc.type = 'button';
  inc.className = 'collage-editable__position-btn collage-editable__position-btn--inc';
  if (axis === 'x') {
    inc.dataset.collageXInc = '';
  } else {
    inc.dataset.collageYInc = '';
  }
  inc.setAttribute('aria-label', `Aumentar posição ${axis.toUpperCase()} — ${id}`);
  inc.textContent = '+';

  const input = document.createElement('input');
  input.type = 'number';
  input.className = 'collage-editable__position-input';
  if (axis === 'x') {
    input.dataset.collageXInput = '';
  } else {
    input.dataset.collageYInput = '';
  }
  input.step = String(POSITION_STEP);
  input.setAttribute('aria-label', `Posição ${axis.toUpperCase()} — ${id}`);

  const dec = document.createElement('button');
  dec.type = 'button';
  dec.className = 'collage-editable__position-btn collage-editable__position-btn--dec';
  if (axis === 'x') {
    dec.dataset.collageXDec = '';
  } else {
    dec.dataset.collageYDec = '';
  }
  dec.setAttribute('aria-label', `Diminuir posição ${axis.toUpperCase()} — ${id}`);
  dec.textContent = '−';

  root.append(inc, input, dec);
  return { root, inc, input, dec };
}

function ensureDragHudGroup(el: HTMLElement, positionHudRoot: HTMLElement): void {
  const state = getState(el);
  if (state.config.drag === false) {
    return;
  }

  const id = el.dataset.collageEditorItem ?? 'peça';
  let group = positionHudRoot.querySelector<HTMLElement>('[data-collage-drag-hud]');

  if (!group) {
    group = document.createElement('div');
    group.className = 'collage-editable__hud-group collage-editable__position-drag';
    group.dataset.collageDragHud = '';
    appendHudLabel(group, PLAY_HUD_LABELS.drag);

    let handle = chromeQuery<HTMLButtonElement>(el, '[data-collage-drag-handle]');
    if (!handle) {
      handle = document.createElement('button');
      handle.type = 'button';
      handle.className = 'collage-editable__drag-handle';
      handle.dataset.collageDragHandle = '';
      handle.setAttribute('aria-label', `Arrastar ${id}`);
    }
    group.appendChild(handle);
    positionHudRoot.insertBefore(group, positionHudRoot.firstChild);
    return;
  }

  appendHudLabel(group, PLAY_HUD_LABELS.drag);
  const handle = chromeQuery<HTMLElement>(el, '[data-collage-drag-handle]');
  if (handle && handle.parentElement !== group) {
    group.appendChild(handle);
  }
  if (group !== positionHudRoot.firstElementChild) {
    positionHudRoot.insertBefore(group, positionHudRoot.firstChild);
  }
}

function ensurePositionHud(el: HTMLElement, collage: HTMLElement): PositionHud {
  let root = chromeQuery<HTMLElement>(el, '[data-collage-position-hud]');
  if (root) {
    ensureDragHudGroup(el, root);
    const x = resolvePositionAxisChrome(root, 'x', PLAY_HUD_LABELS.positionX);
    const y = resolvePositionAxisChrome(root, 'y', PLAY_HUD_LABELS.positionY);
    syncPositionPlayInputs(x.input, y.input, el, collage);
    return { root, x, y };
  }

  const id = el.dataset.collageEditorItem ?? 'peça';
  root = document.createElement('div');
  root.className = 'collage-editable__position-hud';
  root.dataset.collagePositionHud = '';

  const x = createPositionAxisChrome('x', id, PLAY_HUD_LABELS.positionX);
  const y = createPositionAxisChrome('y', id, PLAY_HUD_LABELS.positionY);

  root.append(x.root, y.root);
  inspectorGroup(el, 'position').appendChild(root);
  ensureDragHudGroup(el, root);
  syncPositionPlayInputs(x.input, y.input, el, collage);
  return { root, x, y };
}

function appendHudLabel(group: HTMLElement, text: string): void {
  let label = group.querySelector<HTMLElement>('[data-collage-hud-label]');
  if (!label) {
    label = document.createElement('span');
    label.className = 'collage-editable__hud-label';
    label.dataset.collageHudLabel = '';
    label.setAttribute('aria-hidden', 'true');
    group.insertBefore(label, group.firstChild);
  }
  label.textContent = text;
}

type RotationHud = {
  group: HTMLElement;
  handle: HTMLButtonElement;
  input: HTMLInputElement;
};

function ensureRotationHud(el: HTMLElement): RotationHud | null {
  const state = getState(el);
  const rotationCtrl = state.config.rotation;
  if (!rotationCtrl) {
    return null;
  }

  const hud = ensurePlayHudRoot(el);
  let group = hud.querySelector<HTMLElement>('[data-collage-rotation-hud]');
  if (group) {
    const handle = group.querySelector<HTMLButtonElement>('[data-collage-rotate-handle]');
    const input = group.querySelector<HTMLInputElement>('[data-collage-rotation-input]');
    if (!handle || !input) {
      return null;
    }
    appendHudLabel(group, PLAY_HUD_LABELS.rotation);
    syncRotationPlayInput(input, state);
    return { group, handle, input };
  }

  const id = el.dataset.collageEditorItem ?? 'peça';
  group = document.createElement('div');
  group.className = 'collage-editable__hud-group collage-editable__rotation-hud';
  group.dataset.collageRotationHud = '';
  appendHudLabel(group, PLAY_HUD_LABELS.rotation);

  const handle = document.createElement('button');
  handle.type = 'button';
  handle.className = 'collage-editable__rotate';
  handle.dataset.collageRotateHandle = '';
  handle.setAttribute('aria-label', `Girar ${id}`);
  handle.textContent = '↻';

  const input = document.createElement('input');
  input.type = 'number';
  input.className = 'collage-editable__rotation-input';
  input.dataset.collageRotationInput = '';
  input.min = String(rotationCtrl.min);
  if (rotationCtrl.max !== undefined) {
    input.max = String(rotationCtrl.max);
  }
  input.step = String(rotationCtrl.step);
  input.setAttribute('aria-label', `Rotação — ${id}`);
  syncRotationPlayInput(input, state);

  group.append(handle, input);
  hud.appendChild(group);
  return { group, handle, input };
}

function ensureScaleChrome(el: HTMLElement): ScaleChrome | null {
  const state = getState(el);
  const scaleCtrl = state.config.scale;
  if (!scaleCtrl) {
    return null;
  }

  const existingRoot = chromeQuery<HTMLElement>(el, '[data-collage-scale-chrome]');
  if (existingRoot) {
    const inc = existingRoot.querySelector<HTMLButtonElement>('[data-collage-scale-inc]');
    const input = existingRoot.querySelector<HTMLInputElement>('[data-collage-scale-input]');
    const dec = existingRoot.querySelector<HTMLButtonElement>('[data-collage-scale-dec]');
    if (!inc || !input || !dec) {
      return null;
    }
    appendHudLabel(existingRoot, PLAY_HUD_LABELS.scale);
    syncScalePlayInput(input, state);
    return { root: existingRoot, inc, input, dec };
  }

  const id = el.dataset.collageEditorItem ?? 'peça';
  const hud = ensurePlayHudRoot(el);
  const root = document.createElement('div');
  root.className = 'collage-editable__hud-group collage-editable__scale';
  root.dataset.collageScaleChrome = '';
  appendHudLabel(root, PLAY_HUD_LABELS.scale);

  const inc = document.createElement('button');
  inc.type = 'button';
  inc.className = 'collage-editable__scale-btn collage-editable__scale-btn--inc';
  inc.dataset.collageScaleInc = '';
  inc.setAttribute('aria-label', `Aumentar escala — ${id}`);
  inc.textContent = '+';

  const input = document.createElement('input');
  input.type = 'number';
  input.className = 'collage-editable__scale-input';
  input.dataset.collageScaleInput = '';
  input.min = String(scaleCtrl.min);
  if (scaleCtrl.max !== undefined) {
    input.max = String(scaleCtrl.max);
  }
  input.step = String(scaleCtrl.step);
  input.setAttribute('aria-label', `Escala — ${id}`);
  syncScalePlayInput(input, state);

  const dec = document.createElement('button');
  dec.type = 'button';
  dec.className = 'collage-editable__scale-btn collage-editable__scale-btn--dec';
  dec.dataset.collageScaleDec = '';
  dec.setAttribute('aria-label', `Diminuir escala — ${id}`);
  dec.textContent = '−';

  root.append(inc, input, dec);
  hud.appendChild(root);
  return { root, inc, input, dec };
}

type ZIndexChrome = {
  root: HTMLElement;
  inc: HTMLButtonElement;
  input: HTMLInputElement;
  dec: HTMLButtonElement;
};

function syncZIndexPlayInput(input: HTMLInputElement, z: number) {
  input.value = String(Math.round(z));
}

function ensureZIndexChrome(el: HTMLElement): ZIndexChrome {
  const existingRoot = chromeQuery<HTMLElement>(el, '[data-collage-z-chrome]');
  if (existingRoot) {
    const inc = existingRoot.querySelector<HTMLButtonElement>('[data-collage-z-inc]');
    const input = existingRoot.querySelector<HTMLInputElement>('[data-collage-z-input]');
    const dec = existingRoot.querySelector<HTMLButtonElement>('[data-collage-z-dec]');
    if (!inc || !input || !dec) {
      throw new Error('incomplete z-index chrome');
    }
    appendHudLabel(existingRoot, PLAY_HUD_LABELS.zIndex);
    syncZIndexPlayInput(input, readCollageItemZ(el));
    return { root: existingRoot, inc, input, dec };
  }

  const id = el.dataset.collageEditorItem ?? 'peça';
  const root = document.createElement('div');
  root.className = 'collage-editable__hud-group collage-editable__z-index';
  root.dataset.collageZChrome = '';
  appendHudLabel(root, PLAY_HUD_LABELS.zIndex);

  const inc = document.createElement('button');
  inc.type = 'button';
  inc.className = 'collage-editable__z-btn collage-editable__z-btn--inc';
  inc.dataset.collageZInc = '';
  inc.setAttribute('aria-label', `Aumentar z-index — ${id}`);
  inc.textContent = '+';

  const input = document.createElement('input');
  input.type = 'number';
  input.className = 'collage-editable__z-input';
  input.dataset.collageZInput = '';
  input.min = String(Z_INDEX_MIN);
  input.max = String(Z_INDEX_MAX);
  input.step = String(Z_INDEX_STEP);
  input.setAttribute('aria-label', `Z-index — ${id}`);
  syncZIndexPlayInput(input, readCollageItemZ(el));

  const dec = document.createElement('button');
  dec.type = 'button';
  dec.className = 'collage-editable__z-btn collage-editable__z-btn--dec';
  dec.dataset.collageZDec = '';
  dec.setAttribute('aria-label', `Diminuir z-index — ${id}`);
  dec.textContent = '−';

  root.append(inc, input, dec);
  inspectorGroup(el, 'stack').appendChild(root);
  return { root, inc, input, dec };
}

function snapshotPlayLayout(collage: HTMLElement): CollagePlayPersistV1 {
  const scale = collageScale(collage);
  const screenRect = collage.getBoundingClientRect();
  const rect = { width: screenRect.width / scale, height: screenRect.height / scale };
  const items = [...collage.querySelectorAll<HTMLElement>('[data-collage-editor-item]')];
  const stackTop = Number.parseInt(collage.dataset.collageStackTop ?? '20', 10);

  return {
    v: 1,
    w: rect.width,
    h: rect.height,
    stackTop: Number.isFinite(stackTop) ? stackTop : 20,
    pieces: items.map((el) => {
      const state = getState(el);
      const params = readCollageItemParams(el, collage);
      const record: CollagePlayPersistV1['pieces'][number] = {
        id: params.id,
        x: params.x,
        y: params.y,
        rotation: round(state.rotation, 1),
        moved: state.positioned,
      };
      if (params.z != null) {
        record.z = params.z;
      }
      return record;
    }),
  };
}

function applyPlayLayout(collage: HTMLElement, data: CollagePlayPersistV1) {
  const scale = collageScale(collage);
  const screenRect = collage.getBoundingClientRect();
  const rect = { width: screenRect.width / scale, height: screenRect.height / scale };
  const sx = data.w > 0 && rect.width > 0 ? rect.width / data.w : 1;
  const sy = data.h > 0 && rect.height > 0 ? rect.height / data.h : 1;
  const items = [...collage.querySelectorAll<HTMLElement>('[data-collage-editor-item]')];
  const byId = new Map(items.map((el) => [el.dataset.collageEditorItem ?? '', el]));

  for (const piece of data.pieces) {
    const el = byId.get(piece.id);
    if (!el) {
      continue;
    }
    const state = getState(el);
    if (piece.moved) {
      state.x = piece.x * sx;
      state.y = piece.y * sy;
      state.positioned = true;
      applyLockedPosition(el, collage, state);
    }
    applyRotation(el, state, piece.rotation);
    if (piece.z != null) {
      setCollageItemZIndex(el, collage, piece.z);
    }
    const xInput = chromeQuery<HTMLInputElement>(el, '[data-collage-x-input]');
    const yInput = chromeQuery<HTMLInputElement>(el, '[data-collage-y-input]');
    if (xInput && yInput) {
      syncPositionPlayInputs(xInput, yInput, el, collage);
    }
  }

  for (const piece of data.pieces) {
    const el = byId.get(piece.id);
    if (el) {
      collage.appendChild(el);
    }
  }

  collage.dataset.collageStackTop = String(data.stackTop);
}

function restoreItemOrigin(el: HTMLElement) {
  const origin = itemOrigins.get(el);
  const state = getState(el);
  if (origin) {
    el.style.left = origin.left;
    el.style.top = origin.top;
    el.style.right = origin.right;
    el.style.bottom = origin.bottom;
    el.style.margin = origin.margin;
    el.style.position = origin.position;
    getCollageStackLayer(el).style.zIndex = origin.zIndex;
    if (getCollageStackLayer(el) !== el) {
      el.style.zIndex = '';
    }
    if (origin.rotationAttr == null) {
      delete el.dataset.rotation;
    } else {
      el.dataset.rotation = origin.rotationAttr;
    }
    state.rotation = origin.rotation;
  }
  state.positioned = false;
  state.x = 0;
  state.y = 0;
  applyVisual(el, state);
  const xInput = chromeQuery<HTMLInputElement>(el, '[data-collage-x-input]');
  const yInput = chromeQuery<HTMLInputElement>(el, '[data-collage-y-input]');
  const collage = findCollage(el);
  if (xInput && yInput && collage) {
    syncPositionPlayInputs(xInput, yInput, el, collage);
  }
}

function ensureEditToggle(el: HTMLElement): HTMLButtonElement {
  let toggle = chromeQuery<HTMLButtonElement>(el, '[data-collage-edit-toggle]');
  if (!toggle) {
    toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'collage-editable__edit-toggle';
    toggle.dataset.collageEditToggle = '';
    toggle.setAttribute('aria-pressed', 'false');
    toggle.textContent = 'Editar';
    inspectorGroup(el, 'actions').appendChild(toggle);
  }
  const actions = inspectorGroup(el, 'actions');
  if (toggle.parentElement !== actions) {
    actions.appendChild(toggle);
  }
  return toggle;
}

function isHomeCollageStage(collage: HTMLElement): boolean {
  return collage.matches('[data-home-collage-stage]');
}

function ensurePlaySaveButton(el: HTMLElement): HTMLButtonElement {
  let saveBtn = chromeQuery<HTMLButtonElement>(el, '[data-collage-play-save]');
  if (!saveBtn) {
    saveBtn = document.createElement('button');
    saveBtn.type = 'button';
    saveBtn.className = 'collage-editable__play-save';
    saveBtn.dataset.collagePlaySave = '';
    saveBtn.textContent = 'Salvar';
    inspectorGroup(el, 'actions').appendChild(saveBtn);
  }
  const actions = inspectorGroup(el, 'actions');
  if (saveBtn.parentElement !== actions) {
    actions.appendChild(saveBtn);
  }
  return saveBtn;
}

/**
 * Global collage edit mode: Colagens `[data-collage-hud="on"]`, or Home stage with
 * `#home-container[data-debug-active="true"]`.
 */
export function isCollageGlobalEditMode(collage: HTMLElement): boolean {
  if (collage.dataset.collageHud === 'on') {
    return true;
  }
  const home = collage.closest('#home-container');
  return (
    home?.getAttribute('data-debug-active') === 'true' &&
    collage.matches('[data-home-collage-stage]')
  );
}

/** Play mode: pointer drag/rotate/stack require global edit mode and per-item Editar. */
export function canCollageItemManipulate(el: HTMLElement, collage: HTMLElement): boolean {
  return isCollageGlobalEditMode(collage) && el.dataset.collageEditing === 'true';
}

/** Clears per-item edit toggles and hides play HUD bars. */
export function clearCollageEditingState(root: ParentNode = document): void {
  for (const item of root.querySelectorAll<HTMLElement>('[data-collage-editor-item]')) {
    delete item.dataset.collageEditing;
    syncInspectorEditing(item);
    const toggle = chromeQuery<HTMLButtonElement>(item, '[data-collage-edit-toggle]');
    toggle?.setAttribute('aria-pressed', 'false');
  }
}

function watchHomeCollageEditMode(collage: HTMLElement): () => void {
  const home = collage.closest('#home-container');
  if (!home) {
    return () => undefined;
  }

  const observer = new MutationObserver(() => {
    if (home.getAttribute('data-debug-active') !== 'true') {
      clearCollageEditingState(collage);
    }
  });
  observer.observe(home, { attributes: true, attributeFilter: ['data-debug-active'] });
  return () => observer.disconnect();
}

/**
 * Restore CSS layout, default rotations, and original stack order.
 * Clears `persistKey` in localStorage when provided.
 */
export function resetCollageEditable(root: ParentNode, persistKey?: string): void {
  const collage = findCollage(root);
  if (!collage) {
    return;
  }
  if (persistKey) {
    clearCollagePlayPersist(persistKey);
  }

  const origin = collageOrigins.get(collage);
  const items = origin?.order ?? [
    ...collage.querySelectorAll<HTMLElement>('[data-collage-editor-item]'),
  ];

  for (const el of items) {
    restoreItemOrigin(el);
  }
  for (const el of items) {
    collage.appendChild(el);
  }

  if (origin?.stackTop == null) {
    delete collage.dataset.collageStackTop;
  } else {
    collage.dataset.collageStackTop = origin.stackTop;
  }
}

function bindItem(
  el: HTMLElement,
  collage: HTMLElement,
  mode: CollageEditableMode,
  persist?: PersistHooks
) {
  if (el.dataset.collageEditorBound === 'true') {
    return;
  }
  el.dataset.collageEditorBound = 'true';

  captureItemOrigin(el);
  const state = getState(el);
  const { config } = state;
  const play = mode === 'play';
  const controls = play ? null : ensureCollageControls(el, state);
  const positionHud = play ? ensurePositionHud(el, collage) : null;
  const positionXInput = positionHud?.x.input ?? null;
  const positionYInput = positionHud?.y.input ?? null;
  const rotationHud = play ? ensureRotationHud(el) : null;
  const rotateHandle = rotationHud?.handle ?? null;
  const rotationPlayInput = rotationHud?.input ?? null;
  const scaleChrome = play ? ensureScaleChrome(el) : null;
  const zIndexChrome = play ? ensureZIndexChrome(el) : null;
  const inspector = play ? ensureInspector(el) : null;
  const editToggle = play ? ensureEditToggle(el) : null;
  const playSaveBtn = play && isHomeCollageStage(collage) ? ensurePlaySaveButton(el) : null;
  const rotInput = el.querySelector<HTMLInputElement>('[data-collage-control="rotation"]');
  const scaleInput = el.querySelector<HTMLInputElement>('[data-collage-control="scale"]');
  const scalePlayInput = scaleChrome?.input ?? null;
  const zPlayInput = zIndexChrome?.input ?? null;
  const gapInput = el.querySelector<HTMLInputElement>('[data-collage-control="gap"]');
  const sizeSelect = el.querySelector<HTMLSelectElement>('[data-collage-control="size"]');
  const textSizeSelect = el.querySelector<HTMLSelectElement>('[data-collage-control="textSize"]');
  const fontWeightSelect = el.querySelector<HTMLSelectElement>(
    '[data-collage-control="fontWeight"]'
  );
  const saveBtn = el.querySelector<HTMLButtonElement>('[data-collage-save]');
  const handle = chromeQuery<HTMLElement>(el, '[data-collage-drag-handle]');

  if (play) {
    el.classList.add('collage-editable--interactive');
    placeCollageInspector(el, collage);
  }

  applyVisual(el, state);

  const ac = new AbortController();
  const { signal } = ac;

  rotInput?.addEventListener(
    'input',
    () => {
      ensurePixelPosition(el, collage, state);
      state.rotation = parseControlNumber(rotInput.value, state.rotation);
      el.dataset.rotation = String(state.rotation);
      applyVisual(el, state);
    },
    { signal }
  );

  scaleInput?.addEventListener(
    'input',
    () => {
      ensurePixelPosition(el, collage, state);
      state.scale = parseControlNumber(scaleInput.value, state.scale);
      el.dataset.scale = String(state.scale);
      applyVisual(el, state);
    },
    { signal }
  );

  gapInput?.addEventListener(
    'input',
    () => {
      ensurePixelPosition(el, collage, state);
      state.gap = parseControlNumber(gapInput.value, state.gap);
      el.dataset.gap = String(state.gap);
      applyVisual(el, state);
    },
    { signal }
  );

  sizeSelect?.addEventListener(
    'change',
    () => {
      ensurePixelPosition(el, collage, state);
      state.size = parseTitleSize(sizeSelect.value, state.size);
      el.dataset.size = state.size;
      applyVisual(el, state);
    },
    { signal }
  );

  textSizeSelect?.addEventListener(
    'change',
    () => {
      ensurePixelPosition(el, collage, state);
      state.textSize = parseTextSize(textSizeSelect.value, state.textSize);
      applyVisual(el, state);
    },
    { signal }
  );

  fontWeightSelect?.addEventListener(
    'change',
    () => {
      ensurePixelPosition(el, collage, state);
      state.fontWeight = parseFontWeight(fontWeightSelect.value, state.fontWeight);
      applyVisual(el, state);
    },
    { signal }
  );

  saveBtn?.addEventListener(
    'click',
    (event) => {
      event.preventDefault();
      event.stopPropagation();
      ensurePixelPosition(el, collage, state);
      console.log('[collage-item]', readCollageItemParams(el, collage));
    },
    { signal }
  );

  // Controles não devem iniciar drag nem acionar o Observer de scroll da Home.
  controls?.addEventListener(
    'pointerdown',
    (event) => {
      event.stopPropagation();
    },
    { signal }
  );

  scaleChrome?.root.addEventListener(
    'pointerdown',
    (event) => {
      event.stopPropagation();
    },
    { signal }
  );

  inspector?.addEventListener(
    'pointerdown',
    (event) => {
      event.stopPropagation();
    },
    { signal }
  );

  editToggle?.addEventListener(
    'click',
    (event) => {
      event.preventDefault();
      event.stopPropagation();
      const pressed = editToggle.getAttribute('aria-pressed') === 'true';
      const next = !pressed;
      editToggle.setAttribute('aria-pressed', String(next));
      if (next) {
        el.dataset.collageEditing = 'true';
      } else {
        delete el.dataset.collageEditing;
      }
      syncInspectorEditing(el);
      requestAnimationFrame(() => placeCollageInspector(el, collage));
    },
    { signal }
  );

  editToggle?.addEventListener(
    'pointerdown',
    (event) => {
      event.stopPropagation();
    },
    { signal }
  );

  playSaveBtn?.addEventListener(
    'click',
    (event) => {
      event.preventDefault();
      event.stopPropagation();
      ensurePixelPosition(el, collage, state);
      const id = el.dataset.collageEditorItem;
      if (id) {
        saveHomeCollageItem(collage, id);
      }
    },
    { signal }
  );

  playSaveBtn?.addEventListener(
    'pointerdown',
    (event) => {
      event.stopPropagation();
    },
    { signal }
  );

  for (const label of inspector?.querySelectorAll<HTMLElement>('[data-collage-hud-label]') ?? []) {
    label.addEventListener(
      'pointerdown',
      (event) => {
        event.stopPropagation();
      },
      { signal }
    );
  }

  zIndexChrome?.root.addEventListener(
    'pointerdown',
    (event) => {
      event.stopPropagation();
    },
    { signal }
  );

  const commitRotationPlay = () => {
    if (!rotationPlayInput || !state.config.rotation) {
      return;
    }
    ensurePixelPosition(el, collage, state);
    applyRotation(el, state, parseControlNumber(rotationPlayInput.value, state.rotation));
    syncRotationPlayInput(rotationPlayInput, state);
    persist?.commit('now');
  };

  rotationPlayInput?.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        rotationPlayInput.blur();
      }
    },
    { signal }
  );

  rotationPlayInput?.addEventListener('blur', commitRotationPlay, { signal });

  const commitScalePlay = () => {
    if (!scalePlayInput || !state.config.scale) {
      return;
    }
    ensurePixelPosition(el, collage, state);
    applyScale(el, state, parseControlNumber(scalePlayInput.value, state.scale));
    syncScalePlayInput(scalePlayInput, state);
    persist?.commit('now');
  };

  scaleChrome?.inc.addEventListener(
    'click',
    (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (!state.config.scale) {
        return;
      }
      if (play) {
        bringToFront(el, collage);
      }
      ensurePixelPosition(el, collage, state);
      applyScale(el, state, state.scale + state.config.scale.step);
      if (scalePlayInput) {
        syncScalePlayInput(scalePlayInput, state);
      }
      persist?.commit('now');
    },
    { signal }
  );

  scaleChrome?.dec.addEventListener(
    'click',
    (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (!state.config.scale) {
        return;
      }
      if (play) {
        bringToFront(el, collage);
      }
      ensurePixelPosition(el, collage, state);
      applyScale(el, state, state.scale - state.config.scale.step);
      if (scalePlayInput) {
        syncScalePlayInput(scalePlayInput, state);
      }
      persist?.commit('now');
    },
    { signal }
  );

  scalePlayInput?.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        scalePlayInput.blur();
      }
    },
    { signal }
  );

  scalePlayInput?.addEventListener('blur', commitScalePlay, { signal });

  const commitZIndexPlay = () => {
    if (!zPlayInput) {
      return;
    }
    ensurePixelPosition(el, collage, state);
    applyCollageItemZIndex(el, collage, parseControlNumber(zPlayInput.value, readCollageItemZ(el)));
    persist?.commit('now');
  };

  zIndexChrome?.inc.addEventListener(
    'click',
    (event) => {
      event.preventDefault();
      event.stopPropagation();
      ensurePixelPosition(el, collage, state);
      applyCollageItemZIndex(el, collage, readCollageItemZ(el) + Z_INDEX_STEP);
      persist?.commit('now');
    },
    { signal }
  );

  zIndexChrome?.dec.addEventListener(
    'click',
    (event) => {
      event.preventDefault();
      event.stopPropagation();
      ensurePixelPosition(el, collage, state);
      applyCollageItemZIndex(el, collage, readCollageItemZ(el) - Z_INDEX_STEP);
      persist?.commit('now');
    },
    { signal }
  );

  zPlayInput?.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        zPlayInput.blur();
      }
    },
    { signal }
  );

  zPlayInput?.addEventListener('blur', commitZIndexPlay, { signal });

  const commitPositionPlay = () => {
    if (!positionXInput || !positionYInput) {
      return;
    }
    applyPosition(
      el,
      collage,
      state,
      parseControlNumber(positionXInput.value, state.x),
      parseControlNumber(positionYInput.value, state.y),
      positionHud
    );
    persist?.commit('now');
  };

  positionXInput?.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        positionXInput.blur();
      }
    },
    { signal }
  );

  positionYInput?.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        positionYInput.blur();
      }
    },
    { signal }
  );

  positionXInput?.addEventListener('blur', commitPositionPlay, { signal });
  positionYInput?.addEventListener('blur', commitPositionPlay, { signal });

  positionHud?.x.inc.addEventListener(
    'click',
    (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (play) {
        bringToFront(el, collage);
      }
      ensurePixelPosition(el, collage, state);
      applyPosition(el, collage, state, state.x + POSITION_STEP, state.y, positionHud);
      persist?.commit('now');
    },
    { signal }
  );

  positionHud?.x.dec.addEventListener(
    'click',
    (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (play) {
        bringToFront(el, collage);
      }
      ensurePixelPosition(el, collage, state);
      applyPosition(el, collage, state, state.x - POSITION_STEP, state.y, positionHud);
      persist?.commit('now');
    },
    { signal }
  );

  positionHud?.y.inc.addEventListener(
    'click',
    (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (play) {
        bringToFront(el, collage);
      }
      ensurePixelPosition(el, collage, state);
      applyPosition(el, collage, state, state.x, state.y + POSITION_STEP, positionHud);
      persist?.commit('now');
    },
    { signal }
  );

  positionHud?.y.dec.addEventListener(
    'click',
    (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (play) {
        bringToFront(el, collage);
      }
      ensurePixelPosition(el, collage, state);
      applyPosition(el, collage, state, state.x, state.y - POSITION_STEP, positionHud);
      persist?.commit('now');
    },
    { signal }
  );

  const startRotateSession = (event: PointerEvent, captureTarget: HTMLElement) => {
    if (!config.rotation) {
      return;
    }
    if (play && !canCollageItemManipulate(el, collage)) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (play) {
      bringToFront(el, collage);
    }
    ensurePixelPosition(el, collage, state);

    let rotating = true;
    const pointerId = event.pointerId;
    const originRotation = state.rotation;
    const originAngle = pointerAngleDeg(el, event.clientX, event.clientY);
    el.classList.add('is-dragging', 'is-rotating');
    syncInspectorMotion(el);

    const onPointerMove = (move: PointerEvent) => {
      if (!rotating || move.pointerId !== pointerId) {
        return;
      }
      move.preventDefault();
      move.stopPropagation();
      applyRotation(
        el,
        state,
        originRotation + (pointerAngleDeg(el, move.clientX, move.clientY) - originAngle)
      );
    };

    const endRotate = (end: PointerEvent) => {
      if (!rotating || end.pointerId !== pointerId) {
        return;
      }
      rotating = false;
      el.classList.remove('is-dragging', 'is-rotating');
      syncInspectorMotion(el);
      try {
        captureTarget.releasePointerCapture(end.pointerId);
      } catch {
        // ignore
      }
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', endRotate);
      window.removeEventListener('pointercancel', endRotate);
      persist?.commit('now');
    };

    try {
      captureTarget.setPointerCapture(event.pointerId);
    } catch {
      // ignore
    }
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', endRotate);
    window.addEventListener('pointercancel', endRotate);

    signal.addEventListener(
      'abort',
      () => {
        if (!rotating) {
          return;
        }
        rotating = false;
        el.classList.remove('is-dragging', 'is-rotating');
        syncInspectorMotion(el);
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', endRotate);
        window.removeEventListener('pointercancel', endRotate);
      },
      { once: true }
    );
  };

  rotateHandle?.addEventListener(
    'pointerdown',
    (event) => {
      if (event.button !== 0) {
        return;
      }
      startRotateSession(event, rotateHandle);
    },
    { signal }
  );

  if (handle && config.drag !== false) {
    let dragging = false;
    let pointerId: number | null = null;
    let startX = 0;
    let startY = 0;
    let originX = 0;
    let originY = 0;
    let dragScale = 1;

    const onPointerMove = (event: PointerEvent) => {
      if (!dragging || event.pointerId !== pointerId) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      state.x = originX + (event.clientX - startX) / dragScale;
      state.y = originY + (event.clientY - startY) / dragScale;
      applyVisual(el, state);
      if (positionXInput && positionYInput) {
        positionXInput.value = String(round(state.x));
        positionYInput.value = String(round(state.y));
      }
      placeCollageInspector(el, collage);
    };

    const endDrag = (event: PointerEvent) => {
      if (!dragging || event.pointerId !== pointerId) {
        return;
      }
      dragging = false;
      pointerId = null;
      el.classList.remove('is-dragging');
      syncInspectorMotion(el);
      try {
        handle.releasePointerCapture(event.pointerId);
      } catch {
        // ignore
      }
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', endDrag);
      window.removeEventListener('pointercancel', endDrag);
      persist?.commit('now');
    };

    handle.addEventListener(
      'pointerdown',
      (event) => {
        if (event.button !== 0) {
          return;
        }

        if (play && !canCollageItemManipulate(el, collage)) {
          return;
        }

        if (play && event.shiftKey && config.rotation) {
          startRotateSession(event, handle);
          return;
        }

        event.preventDefault();
        event.stopPropagation();

        if (play) {
          bringToFront(el, collage);
        }
        ensurePixelPosition(el, collage, state);
        if (positionXInput && positionYInput) {
          syncPositionPlayInputs(positionXInput, positionYInput, el, collage);
        }
        dragging = true;
        pointerId = event.pointerId;
        startX = event.clientX;
        startY = event.clientY;
        originX = state.x;
        originY = state.y;
        dragScale = collageScale(collage);
        el.classList.add('is-dragging');
        syncInspectorMotion(el);
        try {
          handle.setPointerCapture(event.pointerId);
        } catch {
          // jsdom / lost capture
        }
        window.addEventListener('pointermove', onPointerMove);
        window.addEventListener('pointerup', endDrag);
        window.addEventListener('pointercancel', endDrag);
      },
      { signal }
    );

    signal.addEventListener('abort', () => {
      if (!dragging) {
        return;
      }
      dragging = false;
      pointerId = null;
      el.classList.remove('is-dragging');
      syncInspectorMotion(el);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', endDrag);
      window.removeEventListener('pointercancel', endDrag);
    });
  } else if (play) {
    el.addEventListener(
      'pointerdown',
      (event) => {
        if (event.button !== 0) {
          return;
        }
        if (!canCollageItemManipulate(el, collage)) {
          return;
        }
        bringToFront(el, collage);
        persist?.commit('now');
      },
      { signal }
    );
  }

  boundCleanups.set(el, () => {
    ac.abort();
    delete el.dataset.collageEditorBound;
    el.classList.remove(
      'collage-editable--debug',
      'collage-editable--interactive',
      'is-dragging',
      'is-rotating'
    );
    controls?.remove();
    inspector?.remove();
  });
}

export function initCollageEditable(
  root: ParentNode = document,
  options: InitCollageEditableOptions = {}
): () => void {
  return homePerfTimeSync(
    'collage:init',
    () => {
      const collage = findCollage(root);
      if (!collage) {
        return () => undefined;
      }

      const mode: CollageEditableMode = options.mode ?? 'debug';
      const persistKey = mode === 'play' ? options.persistKey : undefined;
      const items = [...collage.querySelectorAll<HTMLElement>('[data-collage-editor-item]')];
      captureCollageOrigin(collage, items);

      let persistTimer = 0;
      const persist: PersistHooks | undefined = persistKey
        ? {
            commit(when) {
              const save = () => writeCollagePlayPersist(persistKey, snapshotPlayLayout(collage));
              if (when === 'soon') {
                window.clearTimeout(persistTimer);
                persistTimer = window.setTimeout(save, PLAY_PERSIST_DEBOUNCE_MS);
                return;
              }
              window.clearTimeout(persistTimer);
              save();
            },
          }
        : undefined;

      const flushPersist = () => persist?.commit('now');

      for (const item of items) {
        bindItem(item, collage, mode, persist);
      }

      const unwatchEditMode = mode === 'play' ? watchHomeCollageEditMode(collage) : () => undefined;

      let placeFrame = 0;
      const placeInspectors = () => {
        if (placeFrame !== 0) {
          return;
        }
        placeFrame = window.requestAnimationFrame(() => {
          placeFrame = 0;
          placeAllCollageInspectors(collage);
        });
      };
      if (mode === 'play') {
        placeInspectors();
        window.addEventListener('resize', placeInspectors);
      }
      const resizeObserver =
        mode === 'play' && typeof ResizeObserver !== 'undefined'
          ? new ResizeObserver(placeInspectors)
          : null;
      resizeObserver?.observe(collage);

      if (persistKey) {
        const stored = readCollagePlayPersist(persistKey);
        if (stored) {
          applyPlayLayout(collage, stored);
        }
        window.addEventListener('pagehide', flushPersist);
      }

      return () => {
        unwatchEditMode();
        window.clearTimeout(persistTimer);
        if (mode === 'play') {
          window.removeEventListener('resize', placeInspectors);
          window.cancelAnimationFrame(placeFrame);
        }
        resizeObserver?.disconnect();
        if (persistKey) {
          window.removeEventListener('pagehide', flushPersist);
        }
        for (const item of items) {
          boundCleanups.get(item)?.();
          boundCleanups.delete(item);
        }
      };
    },
    { mode: options.mode ?? 'debug' }
  );
}
