/**
 * Home collage layout persistence (localStorage).
 *
 * Separate from `/colagens` (`gabi:colagens`) — stores full dump params
 * (position, scale, rotation, typography) keyed by item id with merge-on-save.
 */

import {
  COLLAGE_FONT_WEIGHTS,
  COLLAGE_TEXT_SIZES,
  type CollageFontWeight,
  type CollageTextSize,
  type CollageTitleSize,
} from './collage-editable-config';

export const HOME_COLLAGE_STORAGE_KEY = 'gabi:home-collage';

/** Same shape as `CollageItemParams` in collage-editable.ts (kept here to avoid cycles). */
export type HomeCollageItemRecord = {
  id: string;
  x: number;
  y: number;
  scale?: number;
  rotation?: number;
  z?: number;
  gap?: number;
  size?: CollageTitleSize;
  textSize?: CollageTextSize;
  fontWeight?: CollageFontWeight;
};

/** Build-time default layout for the Home sticker stage (no localStorage). */
export const HOME_COLLAGE_DEFAULT_ITEMS: Record<string, HomeCollageItemRecord> = {
  main: {
    id: 'main',
    x: 577.5,
    y: 204.5,
    scale: 2.35,
    rotation: 7,
    z: 50,
  },
  polaroid: {
    id: 'polaroid',
    x: 927.41,
    y: 262.86,
    scale: 1.5,
    rotation: -15,
    z: 60,
  },
  g: {
    id: 'g',
    x: 843.51,
    y: 50.54,
    scale: 1.23,
    rotation: -25,
    z: 191,
  },
  'star-right-gif': {
    id: 'star-right-gif',
    x: 1079.41,
    y: 233.7,
    scale: 1,
    rotation: -0.4,
    z: 183,
  },
  chaveiro: {
    id: 'chaveiro',
    x: 293.09,
    y: 318.52,
    scale: 2,
    rotation: -15,
    z: 194,
  },
  'text-artista': {
    id: 'text-artista',
    x: 35.4,
    y: 299.44,
    scale: 1,
    rotation: 0,
    z: 201,
  },
  'text-designer': {
    id: 'text-designer',
    x: 202.7,
    y: 28.09,
    scale: 1,
    rotation: 0,
    z: 202,
  },
};

export type HomeSectionId = 'stage' | 'hint' | 'nav';

/** Layout shell for the three Home flex sections (Y offset + box + contrast bg). */
export type HomeSectionRecord = {
  id: HomeSectionId;
  y: number;
  height: number;
  background: string;
  width?: number;
};

/** Build-time defaults for the Home flex column (no localStorage). */
export const HOME_SECTION_DEFAULTS: Record<HomeSectionId, HomeSectionRecord> = {
  stage: {
    id: 'stage',
    y: 0,
    width: 1280,
    height: 640,
    background: '#ffc6f8',
  },
  hint: {
    id: 'hint',
    y: 0,
    height: 56,
    background: '#c6e4ff',
  },
  nav: {
    id: 'nav',
    y: 0,
    height: 140,
    background: '#d4f5c6',
  },
};

export const HOME_SECTION_IDS: readonly HomeSectionId[] = ['stage', 'hint', 'nav'];

export type TextCompositionFontFamily = 'body' | 'display' | 'pixel';

export const TEXT_COMPOSITION_FONT_FAMILIES: readonly TextCompositionFontFamily[] = [
  'body',
  'display',
  'pixel',
];

export const TEXT_COMPOSITION_MAX_CHARS = 500;

export const TEXT_COMPOSITION_DEFAULT_HINT_TEXT =
  '(˚｡* Fique à vontade para explorar todas as sessões ˚｡*)';

/**
 * Textos padrão da dica antes da #347 (sinais antigos, PT e EN). Um arranjo
 * salvo no `localStorage` com um deles guarda só o padrão de então, não uma
 * edição: ao carregar, ele cede o lugar ao texto atual da página.
 */
export const TEXT_COMPOSITION_LEGACY_HINT_TEXTS: readonly string[] = [
  '(° ｡ * Fique à vontade para explorar todas as sessões * ｡ °)',
  '(° ｡ * Feel free to explore every section * ｡ °)',
];

/** Troca um texto padrão antigo salvo pelo `currentText`; mantém a tipografia salva. */
export function replaceLegacyDefaultText(
  saved: TextCompositionRecord,
  currentText: string
): TextCompositionRecord {
  return TEXT_COMPOSITION_LEGACY_HINT_TEXTS.includes(saved.text)
    ? { ...saved, text: currentText }
    : saved;
}

/** Copy + typography for a TextComposition instance, keyed by stable id. */
export type TextCompositionRecord = {
  id: string;
  text: string;
  textSize: CollageTextSize;
  fontWeight: CollageFontWeight;
  fontFamily: TextCompositionFontFamily;
  italic: boolean;
};

export const TEXT_COMPOSITION_HINT_DEFAULT: TextCompositionRecord = {
  id: 'hint',
  text: TEXT_COMPOSITION_DEFAULT_HINT_TEXT,
  textSize: 'xs',
  fontWeight: 'regular',
  fontFamily: 'body',
  italic: false,
};

export type HomeCollagePersistV1 = {
  v: 1;
  /** Item params keyed by stable collage id (`main`, `g`, `polaroid`, …). */
  items: Record<string, HomeCollageItemRecord>;
  /** Home flex sections (`stage`, `hint`, `nav`). */
  sections?: Record<string, HomeSectionRecord>;
  /** TextComposition instances keyed by id (`hint`, …). */
  texts?: Record<string, TextCompositionRecord>;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function finiteNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function parseItem(raw: unknown): HomeCollageItemRecord | null {
  if (!isRecord(raw) || typeof raw.id !== 'string' || raw.id.length === 0) {
    return null;
  }
  const item: HomeCollageItemRecord = {
    id: raw.id,
    x: finiteNumber(raw.x, 0),
    y: finiteNumber(raw.y, 0),
  };
  if (typeof raw.scale === 'number' && Number.isFinite(raw.scale)) {
    item.scale = raw.scale;
  }
  if (typeof raw.rotation === 'number' && Number.isFinite(raw.rotation)) {
    item.rotation = raw.rotation;
  }
  if (typeof raw.z === 'number' && Number.isFinite(raw.z)) {
    item.z = raw.z;
  }
  if (typeof raw.gap === 'number' && Number.isFinite(raw.gap)) {
    item.gap = raw.gap;
  }
  if (typeof raw.size === 'string') {
    item.size = raw.size as CollageTitleSize;
  }
  if (typeof raw.textSize === 'string') {
    item.textSize = raw.textSize as CollageTextSize;
  }
  if (typeof raw.fontWeight === 'string') {
    item.fontWeight = raw.fontWeight as CollageFontWeight;
  }
  return item;
}

function isHomeSectionId(value: string): value is HomeSectionId {
  return value === 'stage' || value === 'hint' || value === 'nav';
}

function parseHexColor(value: unknown, fallback: string): string {
  if (typeof value !== 'string') {
    return fallback;
  }
  const trimmed = value.trim();
  if (/^#([\da-f]{3}|[\da-f]{6}|[\da-f]{8})$/i.test(trimmed)) {
    return trimmed;
  }
  return fallback;
}

function parseSection(raw: unknown): HomeSectionRecord | null {
  if (!isRecord(raw) || typeof raw.id !== 'string' || !isHomeSectionId(raw.id)) {
    return null;
  }
  const fallback = HOME_SECTION_DEFAULTS[raw.id];
  const section: HomeSectionRecord = {
    id: raw.id,
    y: finiteNumber(raw.y, fallback.y),
    height: finiteNumber(raw.height, fallback.height),
    background: parseHexColor(raw.background, fallback.background),
  };
  if (raw.id === 'stage') {
    section.width = finiteNumber(raw.width, fallback.width ?? 1280);
  }
  return section;
}

function isTextSize(value: string): value is CollageTextSize {
  return (COLLAGE_TEXT_SIZES as readonly string[]).includes(value);
}

function isFontWeight(value: string): value is CollageFontWeight {
  return (COLLAGE_FONT_WEIGHTS as readonly string[]).includes(value);
}

function isFontFamily(value: string): value is TextCompositionFontFamily {
  return (TEXT_COMPOSITION_FONT_FAMILIES as readonly string[]).includes(value);
}

function clampText(value: string): string {
  return value.slice(0, TEXT_COMPOSITION_MAX_CHARS);
}

function parseTextComposition(raw: unknown): TextCompositionRecord | null {
  if (!isRecord(raw) || typeof raw.id !== 'string' || raw.id.length === 0) {
    return null;
  }
  const text = typeof raw.text === 'string' ? clampText(raw.text) : '';
  const textSize =
    typeof raw.textSize === 'string' && isTextSize(raw.textSize) ? raw.textSize : 'xs';
  const fontWeight =
    typeof raw.fontWeight === 'string' && isFontWeight(raw.fontWeight) ? raw.fontWeight : 'regular';
  const fontFamily =
    typeof raw.fontFamily === 'string' && isFontFamily(raw.fontFamily) ? raw.fontFamily : 'body';
  return {
    id: raw.id,
    text,
    textSize,
    fontWeight,
    fontFamily,
    italic: raw.italic === true,
  };
}

export function parseHomeCollagePersist(raw: string | null): HomeCollagePersistV1 | null {
  if (!raw) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || parsed.v !== 1) {
      return null;
    }
    const items: Record<string, HomeCollageItemRecord> = {};
    if (isRecord(parsed.items)) {
      for (const [key, value] of Object.entries(parsed.items)) {
        const item = parseItem(value);
        if (item) {
          items[key] = item;
        }
      }
    }
    const sections: Record<string, HomeSectionRecord> = {};
    if (isRecord(parsed.sections)) {
      for (const [key, value] of Object.entries(parsed.sections)) {
        const section = parseSection(value);
        if (section) {
          sections[key] = section;
        }
      }
    }
    const texts: Record<string, TextCompositionRecord> = {};
    if (isRecord(parsed.texts)) {
      for (const [key, value] of Object.entries(parsed.texts)) {
        const text = parseTextComposition(value);
        if (text) {
          texts[key] = { ...text, id: key };
        }
      }
    }
    if (
      Object.keys(items).length === 0 &&
      Object.keys(sections).length === 0 &&
      Object.keys(texts).length === 0
    ) {
      return null;
    }
    const result: HomeCollagePersistV1 = { v: 1, items };
    if (Object.keys(sections).length > 0) {
      result.sections = sections;
    }
    if (Object.keys(texts).length > 0) {
      result.texts = texts;
    }
    return result;
  } catch {
    return null;
  }
}

export function readHomeCollagePersist(key: string): HomeCollagePersistV1 | null {
  try {
    return parseHomeCollagePersist(localStorage.getItem(key));
  } catch {
    return null;
  }
}

export function writeHomeCollagePersist(key: string, data: HomeCollagePersistV1): void {
  try {
    localStorage.setItem(key, JSON.stringify(data));
  } catch {
    // QuotaExceededError / private mode — keep the session layout in memory.
  }
}

export function clearHomeCollagePersist(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    // ignore
  }
}

/** Update saved ids from the DOM snapshot; keep ids not present in `current`. */
export function mergeHomeCollageItems(
  existing: HomeCollagePersistV1 | null,
  current: HomeCollageItemRecord[]
): HomeCollagePersistV1 {
  const items = { ...(existing?.items ?? {}) };
  for (const item of current) {
    items[item.id] = item;
  }
  return { v: 1, items, sections: existing?.sections, texts: existing?.texts };
}

export function mergeHomeSections(
  existing: HomeCollagePersistV1 | null,
  current: HomeSectionRecord[]
): HomeCollagePersistV1 {
  const sections = { ...(existing?.sections ?? {}) };
  for (const section of current) {
    sections[section.id] = section;
  }
  return { v: 1, items: existing?.items ?? {}, sections, texts: existing?.texts };
}

export function mergeHomeTexts(
  existing: HomeCollagePersistV1 | null,
  current: TextCompositionRecord[]
): HomeCollagePersistV1 {
  const texts = { ...(existing?.texts ?? {}) };
  for (const text of current) {
    texts[text.id] = text;
  }
  return { v: 1, items: existing?.items ?? {}, sections: existing?.sections, texts };
}

export function mergeAndWriteHomeCollagePersist(
  key: string,
  current: HomeCollageItemRecord[]
): void {
  const existing = readHomeCollagePersist(key);
  writeHomeCollagePersist(key, mergeHomeCollageItems(existing, current));
}

export function mergeAndWriteHomeSections(key: string, current: HomeSectionRecord[]): void {
  const existing = readHomeCollagePersist(key);
  writeHomeCollagePersist(key, mergeHomeSections(existing, current));
}

export function mergeAndWriteHomeTexts(key: string, current: TextCompositionRecord[]): void {
  const existing = readHomeCollagePersist(key);
  writeHomeCollagePersist(key, mergeHomeTexts(existing, current));
}
