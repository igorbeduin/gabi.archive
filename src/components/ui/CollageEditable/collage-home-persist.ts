/**
 * Home collage layout persistence (localStorage).
 *
 * Separate from `/colagens` (`gabi:colagens`) — stores full dump params
 * (position, scale, rotation, typography) keyed by item id with merge-on-save.
 */

import type {
  CollageFontWeight,
  CollageTextSize,
  CollageTitleSize,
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

export type HomeCollagePersistV1 = {
  v: 1;
  /** Item params keyed by stable collage id (`main`, `g`, `polaroid`, …). */
  items: Record<string, HomeCollageItemRecord>;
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

export function parseHomeCollagePersist(raw: string | null): HomeCollagePersistV1 | null {
  if (!raw) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || parsed.v !== 1 || !isRecord(parsed.items)) {
      return null;
    }
    const items: Record<string, HomeCollageItemRecord> = {};
    for (const [key, value] of Object.entries(parsed.items)) {
      const item = parseItem(value);
      if (item) {
        items[key] = item;
      }
    }
    if (Object.keys(items).length === 0) {
      return null;
    }
    return { v: 1, items };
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
  return { v: 1, items };
}

export function mergeAndWriteHomeCollagePersist(
  key: string,
  current: HomeCollageItemRecord[]
): void {
  const existing = readHomeCollagePersist(key);
  writeHomeCollagePersist(key, mergeHomeCollageItems(existing, current));
}
