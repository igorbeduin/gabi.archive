/**
 * Play-mode collage layout persistence (localStorage).
 *
 * Namespaced key for `/colagens` so Home `gabi-debug` (and any future Home
 * collage dumps) never collide.
 */

/**
 * `:v3` desde o grid das janelas (#273): as peças começam em células, então o
 * arranjo da prancha 16:9 (`:v2`, #34) e o do palco quadrado (sem sufixo) não
 * valem mais. As chaves antigas são apagadas no init.
 */
export const COLAGENS_STORAGE_KEY = 'gabi:colagens:v3';
export const COLAGENS_LEGACY_STORAGE_KEYS = ['gabi:colagens', 'gabi:colagens:v2'] as const;

/** Debounce for high-frequency inputs (wheel). Pointerup saves immediately. */
export const PLAY_PERSIST_DEBOUNCE_MS = 300;

export type CollagePlayPieceRecord = {
  id: string;
  x: number;
  y: number;
  rotation: number;
  /** Uniform scale. Omitted in older snapshots — callers use the SSR default. */
  scale?: number;
  /** Inline stack z-index, omitted when the piece still uses CSS z-index. */
  z?: number;
  /** True when left/top were baked to pixels (drag). CSS % layout otherwise. */
  moved: boolean;
};

export type CollagePlayPersistV1 = {
  v: 1;
  w: number;
  h: number;
  stackTop: number;
  pieces: CollagePlayPieceRecord[];
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function finiteNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/**
 * Faixa sã de `z` e `stackTop` (#306). O storage é editável por quem usa o
 * navegador: sem limite, `1e300` vira um `z-index` inválido ou alto o bastante
 * para a peça cobrir o hint e os botões da página.
 */
export const COLAGENS_STACK_MIN = 0;
export const COLAGENS_STACK_MAX = 10000;

/** Camada de pilha inteira e presa à faixa sã; fora de número finito, o fallback. */
function stackLayer<T extends number | undefined>(value: unknown, fallback: T): number | T {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(COLAGENS_STACK_MAX, Math.max(COLAGENS_STACK_MIN, Math.round(value)));
}

function parsePiece(raw: unknown): CollagePlayPieceRecord | null {
  if (!isRecord(raw) || typeof raw.id !== 'string' || raw.id.length === 0) {
    return null;
  }
  return {
    id: raw.id,
    x: finiteNumber(raw.x, 0),
    y: finiteNumber(raw.y, 0),
    rotation: finiteNumber(raw.rotation, 0),
    scale: typeof raw.scale === 'number' && Number.isFinite(raw.scale) ? raw.scale : undefined,
    z: stackLayer(raw.z, undefined),
    moved: raw.moved === true,
  };
}

export function parseCollagePlayPersist(raw: string | null): CollagePlayPersistV1 | null {
  if (!raw) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || parsed.v !== 1 || !Array.isArray(parsed.pieces)) {
      return null;
    }
    const pieces = parsed.pieces
      .map(parsePiece)
      .filter((piece): piece is CollagePlayPieceRecord => piece !== null);
    if (pieces.length === 0) {
      return null;
    }
    return {
      v: 1,
      w: finiteNumber(parsed.w, 0),
      h: finiteNumber(parsed.h, 0),
      stackTop: stackLayer(parsed.stackTop, 20),
      pieces,
    };
  } catch {
    return null;
  }
}

export function readCollagePlayPersist(key: string): CollagePlayPersistV1 | null {
  try {
    return parseCollagePlayPersist(localStorage.getItem(key));
  } catch {
    return null;
  }
}

export function writeCollagePlayPersist(key: string, data: CollagePlayPersistV1): void {
  try {
    localStorage.setItem(key, JSON.stringify(data));
  } catch {
    // QuotaExceededError / private mode — keep the session layout in memory.
  }
}

export function clearCollagePlayPersist(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    // ignore
  }
}
