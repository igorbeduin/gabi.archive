/**
 * CollageEditable runtime — drag + config-driven controls + Save / dump-all.
 *
 * Capabilities come from `data-collage-config` (JSON CollageEditorConfig).
 * Dump includes only `id`, `x`, `y` and fields present in that config.
 *
 * Editor chrome is **not** in the Astro SSR markup (render bypass). Controls
 * are mounted from config on first `initCollageEditable` (debug on).
 * Public playground (`mode: 'play'`) binds drag/rotate/stack without chrome.
 * Used on `/colagens` (with persistKey) and on the Home landing stage
 * (no persist). Optional `persistKey` writes the
 * layout to localStorage.
 */

import { syncHaloTitle } from '../../../lib/halo-title';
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
  type CollagePlayPersistV1,
  clearCollagePlayPersist,
  PLAY_PERSIST_DEBOUNCE_MS,
  readCollagePlayPersist,
  writeCollagePlayPersist,
} from './collage-play-persist';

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
  COLLAGE_TEXT_SIZES,
  COLLAGE_TITLE_SIZES,
  collageConfig,
} from './collage-editable-config';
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
   * localStorage key. Play mode only: restore on init, save on pointerup
   * (and debounced wheel). Namespaced by the caller (`gabi:colagens`).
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

const TITLE_SIZE_CLASS_RE = /dynamic-title--(xl|2xl|3xl|hero)/g;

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
  fallback: { min: number; max: number; step: number; default: number }
): CollageEditorConfig['scale'] {
  if (!isRecord(raw)) {
    return { ...fallback };
  }
  const min = typeof raw.min === 'number' ? raw.min : fallback.min;
  const max = typeof raw.max === 'number' ? raw.max : fallback.max;
  const step = typeof raw.step === 'number' ? raw.step : fallback.step;
  const def =
    typeof raw.default === 'number'
      ? raw.default
      : typeof fallback.default === 'number'
        ? fallback.default
        : undefined;
  return { min, max, step, default: def };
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
        max: 2.5,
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
        default: 1.5,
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
    const gap = Number(el.dataset.gap ?? config.gap?.default ?? 1.5);
    state = {
      x: 0,
      y: 0,
      scale: Number.isFinite(scale) ? scale : 1,
      rotation: Number.isFinite(rotation) ? rotation : 0,
      gap: Number.isFinite(gap) ? gap : 1.5,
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

function ensurePixelPosition(el: HTMLElement, collage: HTMLElement, state: ItemState) {
  if (state.positioned) {
    return;
  }

  const collageRect = collage.getBoundingClientRect();
  const rect = el.getBoundingClientRect();
  state.x = rect.left - collageRect.left;
  state.y = rect.top - collageRect.top;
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
    zIndex: el.style.zIndex,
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

function applyVisual(el: HTMLElement, state: ItemState) {
  const visual = el.querySelector<HTMLElement>('[data-collage-drag-handle]');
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

  return base;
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
    return toParams(el, state, rect.left - collageRect.left, rect.top - collageRect.top);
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

function appendNumberField(
  controls: HTMLElement,
  id: string,
  key: 'rotation' | 'scale' | 'gap',
  ctrl: { min: number; max: number; step: number; default?: number },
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
  input.max = String(ctrl.max);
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

function clampNumber(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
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
  const visual = el.querySelector<HTMLElement>('[data-collage-drag-handle]') ?? el;
  const rect = visual.getBoundingClientRect();
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  return (Math.atan2(clientY - cy, clientX - cx) * 180) / Math.PI;
}

function bringToFront(el: HTMLElement, collage: HTMLElement) {
  const current = Number.parseInt(collage.dataset.collageStackTop ?? '20', 10);
  const next = Number.isFinite(current) ? current + 1 : 21;
  collage.dataset.collageStackTop = String(next);
  el.style.zIndex = String(next);
  collage.appendChild(el);
}

function applyRotation(el: HTMLElement, state: ItemState, next: number) {
  const { rotation } = state.config;
  if (!rotation) {
    return;
  }
  state.rotation = clampNumber(wrapRotation(next), rotation.min, rotation.max);
  el.dataset.rotation = String(state.rotation);
  applyVisual(el, state);
}

function ensureRotateHandle(el: HTMLElement): HTMLButtonElement | null {
  const state = getState(el);
  if (!state.config.rotation) {
    return null;
  }
  const existing = el.querySelector<HTMLButtonElement>('[data-collage-rotate-handle]');
  if (existing) {
    return existing;
  }
  const id = el.dataset.collageEditorItem ?? 'peça';
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'collage-editable__rotate';
  btn.dataset.collageRotateHandle = '';
  btn.setAttribute('aria-label', `Girar ${id}`);
  btn.textContent = '↻';
  el.appendChild(btn);
  return btn;
}

function snapshotPlayLayout(collage: HTMLElement): CollagePlayPersistV1 {
  const rect = collage.getBoundingClientRect();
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
      const zRaw = Number.parseInt(el.style.zIndex || '', 10);
      const record: CollagePlayPersistV1['pieces'][number] = {
        id: params.id,
        x: params.x,
        y: params.y,
        rotation: round(state.rotation, 1),
        moved: state.positioned,
      };
      if (Number.isFinite(zRaw)) {
        record.z = zRaw;
      }
      return record;
    }),
  };
}

function applyPlayLayout(collage: HTMLElement, data: CollagePlayPersistV1) {
  const rect = collage.getBoundingClientRect();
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
      el.style.zIndex = String(piece.z);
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
    el.style.zIndex = origin.zIndex;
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
  const rotateHandle = play ? ensureRotateHandle(el) : null;
  const rotInput = el.querySelector<HTMLInputElement>('[data-collage-control="rotation"]');
  const scaleInput = el.querySelector<HTMLInputElement>('[data-collage-control="scale"]');
  const gapInput = el.querySelector<HTMLInputElement>('[data-collage-control="gap"]');
  const sizeSelect = el.querySelector<HTMLSelectElement>('[data-collage-control="size"]');
  const textSizeSelect = el.querySelector<HTMLSelectElement>('[data-collage-control="textSize"]');
  const fontWeightSelect = el.querySelector<HTMLSelectElement>(
    '[data-collage-control="fontWeight"]'
  );
  const saveBtn = el.querySelector<HTMLButtonElement>('[data-collage-save]');
  const handle = el.querySelector<HTMLElement>('[data-collage-drag-handle]');

  if (play) {
    el.classList.add('collage-editable--interactive');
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

  const startRotateSession = (event: PointerEvent, captureTarget: HTMLElement) => {
    if (!config.rotation) {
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

  if (play && config.rotation) {
    el.addEventListener(
      'wheel',
      (event) => {
        event.preventDefault();
        bringToFront(el, collage);
        applyRotation(el, state, state.rotation + event.deltaY * 0.15);
        persist?.commit('soon');
      },
      { signal, passive: false }
    );
  }

  if (handle && config.drag !== false) {
    let dragging = false;
    let pointerId: number | null = null;
    let startX = 0;
    let startY = 0;
    let originX = 0;
    let originY = 0;

    const onPointerMove = (event: PointerEvent) => {
      if (!dragging || event.pointerId !== pointerId) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      state.x = originX + (event.clientX - startX);
      state.y = originY + (event.clientY - startY);
      applyVisual(el, state);
    };

    const endDrag = (event: PointerEvent) => {
      if (!dragging || event.pointerId !== pointerId) {
        return;
      }
      dragging = false;
      pointerId = null;
      el.classList.remove('is-dragging');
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
        // HomeNav (and any future controls) live inside `__visual` when it is the
        // drag handle. preventDefault here would swallow the subsequent click and
        // block <a href> navigation — only start a drag outside interactive targets.
        const target = event.target;
        if (
          target instanceof Element &&
          target.closest('a[href], button, input, select, textarea, label')
        ) {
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
        dragging = true;
        pointerId = event.pointerId;
        startX = event.clientX;
        startY = event.clientY;
        originX = state.x;
        originY = state.y;
        el.classList.add('is-dragging');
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
    rotateHandle?.remove();
  });
}

export function initCollageEditable(
  root: ParentNode = document,
  options: InitCollageEditableOptions = {}
): () => void {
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

  if (persistKey) {
    const stored = readCollagePlayPersist(persistKey);
    if (stored) {
      applyPlayLayout(collage, stored);
    }
    window.addEventListener('pagehide', flushPersist);
  }

  return () => {
    window.clearTimeout(persistTimer);
    if (persistKey) {
      window.removeEventListener('pagehide', flushPersist);
    }
    for (const item of items) {
      boundCleanups.get(item)?.();
      boundCleanups.delete(item);
    }
  };
}
