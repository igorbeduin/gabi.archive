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

/**
 * Composição padrão da colagem da Home (sem `localStorage`), em px de desenho do quadro de
 * 1920 × 1080 do Figma (tela `TELA INICIAL`, #352). A colagem ocupa 1920 × 866 a partir do topo,
 * então x/y aqui são os do Figma. Cada peça tem a largura do Figma no CSS
 * (`CollageEditable.styles.scss`) e roda em torno do próprio centro: x/y é o canto da peça sem a
 * rotação, com o centro no centro da caixa do Figma.
 */
export const HOME_COLLAGE_DEFAULT_ITEMS: Record<string, HomeCollageItemRecord> = {
  // Retrato 869,42 × 869,42 girado 5,25°, centrado em (969,9, 465,6): a caixa girada é a de
  // 945 × 945 em (497, −7) da camada `gif_foto` (#375).
  main: {
    id: 'main',
    x: 535.19,
    y: 30.89,
    scale: 1,
    rotation: 5.25,
    z: 50,
  },

  // Flor 438 × 547,5 girada −11,99°; a caixa girada é 542 × 626 em (1280, 246).
  polaroid: {
    id: 'polaroid',
    x: 1332,
    y: 285.25,
    scale: 1,
    rotation: -11.99,
    z: 60,
  },
  // "Gabi" em pérolas: o recorte do Figma, 334,07 × 207,16 girado −8,45°, centrado em
  // (1416,05, 137) como a camada `GABI_brilho` (#375).
  g: {
    id: 'g',
    x: 1249.02,
    y: 33.42,
    scale: 1,
    rotation: -8.45,
    z: 191,
  },
  // Estrela prateada: o quadro de 1080 do arquivo vira 586 × 586 em (1485, 175); a estrela
  // visível (117 × 113 em (407, 320) do quadro) fica em 63,5 × 61,3.
  'star-right-gif': {
    id: 'star-right-gif',
    x: 1705.84,
    y: 348.63,
    scale: 1,
    rotation: 0,
    z: 183,
  },
  // Chaveiro espelhado: a imagem do Figma (1080 × 1080) em 540 × 540, em (278,8, 350) como a
  // camada `chaveiro` (#375).
  chaveiro: {
    id: 'chaveiro',
    x: 278.8,
    y: 350,
    scale: 1,
    rotation: 0,
    z: 194,
  },
  // ARTISTA MULTIMÍDIA com a estrela, 205 × 200 em (137, 442) (decisão do dono, #352).
  'text-artista': {
    id: 'text-artista',
    x: 137,
    y: 442,
    scale: 1,
    rotation: 0,
    z: 201,
  },
  // DESIGNER GRÁFICO: a estrela de 200 × 212 em (372, 140), o texto logo abaixo.
  'text-designer': {
    id: 'text-designer',
    x: 372,
    y: 140,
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

/**
 * Coluna da Home (sem `localStorage`): as três seções somam o quadro de 1920 × 1080 do Figma
 * (#352), sem espaço entre elas. Colagem de 0 a 866, dica de 866 a 938 (o texto começa em 866) e
 * menu de 938 a 1080. Em janelas menores, a escala da #330 encolhe o conjunto.
 */
export const HOME_SECTION_DEFAULTS: Record<HomeSectionId, HomeSectionRecord> = {
  stage: {
    id: 'stage',
    y: 0,
    width: 1920,
    height: 866,
    background: 'var(--nav-about)',
  },
  hint: {
    id: 'hint',
    y: 0,
    height: 72,
    background: '#c6e4ff',
  },
  nav: {
    id: 'nav',
    y: 0,
    height: 142,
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
