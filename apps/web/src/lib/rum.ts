/**
 * RUM do site público (#161, ADR 015, dataset `gabi_rum`): o esquema fechado do beacon que o
 * navegador manda para `POST /api/rum`, a validação no Worker e a rota em si.
 *
 * Puro (sem `astro:*` nem `cloudflare:*`): o cliente (`rum-client.ts`) usa os mesmos tipos e a
 * mesma normalização, e os testes chamam `handleRum` direto. Nada sensível: nem IP, nem cookie,
 * nem identificador, nem o caminho exato (só o tipo de página). O IP só serve de chave do limite
 * de taxa, em memória.
 */
import { type DataPoint, type MetricsDataset, pageTypeOf, recordSafely } from './metrics';

/** Caminho da rota (`src/pages/api/rum.ts`). */
export const RUM_PATH = '/api/rum';
/** Versão do esquema do beacon. */
export const RUM_VERSION = 1;
/** Tamanho máximo do corpo do beacon, em bytes. */
export const RUM_MAX_BYTES = 8192;
/** Eventos por beacon, no máximo. */
export const RUM_MAX_EVENTS = 24;
/** Amostragem quando `RUM_SAMPLE` falta ou é inválida (ADR 015: 10% no lançamento). */
export const RUM_DEFAULT_SAMPLE = 0.1;
/** Tamanho máximo da mensagem de erro normalizada. */
export const RUM_MESSAGE_MAX = 120;

/** Tipos de página aceitos (os de `pageTypeOf`). */
const PAGES = new Set([
  'home',
  'about',
  'archive',
  'branding',
  'colagens',
  'contato',
  'trabalhos',
  'showcase',
  '404',
  'outra',
]);
const VITALS = new Set(['LCP', 'INP', 'CLS', 'TTFB']);
const RATINGS = new Set(['good', 'needs-improvement', 'poor']);
const NAVIGATIONS = new Set([
  'navigate',
  'reload',
  'back-forward',
  'back-forward-cache',
  'prerender',
  'restore',
  'soft-navigation',
]);
export const MEDIA_KINDS = ['image', 'gif', 'video'] as const;
export type MediaKind = (typeof MEDIA_KINDS)[number];
const MEDIA_KIND_SET = new Set<string>(MEDIA_KINDS);

/** Teto de qualquer duração (ms) e contagem: o resto é lixo ou ataque. */
const MAX_MS = 600_000;
const MAX_COUNT = 10_000;
const MAX_BYTES = 1e10;

export type RumEvent =
  | {
      t: 'vital';
      page: string;
      name: 'LCP' | 'INP' | 'CLS' | 'TTFB';
      value: number;
      rating: 'good' | 'needs-improvement' | 'poor';
      nav: string;
    }
  | {
      t: 'media';
      page: string;
      kind: MediaKind;
      count: number;
      maxMs: number;
      totalMs: number;
      bytes: number;
    }
  | { t: 'longtask'; page: string; count: number; totalMs: number; maxMs: number }
  | {
      t: 'idle';
      page: string;
      windowMs: number;
      /** Quadros longos (Long Animation Frames) na janela parada; `-1` = navegador sem suporte. */
      frames: number;
      framesMs: number;
      longtasks: number;
      /** Animações CSS/WAAPI rodando no início da janela. */
      animations: number;
    }
  | { t: 'error'; page: string; message: string; file: string; count: number };

export interface RumBeacon {
  v: typeof RUM_VERSION;
  events: RumEvent[];
}

/** Configuração do RUM, das variáveis do Worker. */
export interface RumConfig {
  enabled: boolean;
  /** Fração das visitas que mandam beacon, de 0 a 1. */
  sample: number;
}

/** `RUM_ENABLED` só liga com `true`; `RUM_SAMPLE` vai de 0 a 1 (ausente ou inválida = 10%). */
export function rumConfig(env: { RUM_ENABLED?: string; RUM_SAMPLE?: string }): RumConfig {
  const raw = env.RUM_SAMPLE?.trim();
  const parsed = Number(raw);
  const sample =
    raw && Number.isFinite(parsed) ? Math.min(Math.max(parsed, 0), 1) : RUM_DEFAULT_SAMPLE;
  return { enabled: env.RUM_ENABLED?.trim() === 'true', sample };
}

/** A amostragem que o layout põe no HTML, ou `null` com o RUM desligado (nada no HTML). */
export function rumSampleForPage(env: {
  RUM_ENABLED?: string;
  RUM_SAMPLE?: string;
}): number | null {
  const config = rumConfig(env);
  return config.enabled ? config.sample : null;
}

/** Tipo de página do caminho, igual ao das métricas de back. */
export const rumPageOf = pageTypeOf;

/**
 * Mensagem de erro sem dado do visitante: URLs, e-mails e números saem, espaços colapsam, e o
 * texto é cortado em `RUM_MESSAGE_MAX`.
 */
export function normalizeErrorMessage(message: string): string {
  return message
    .replace(/[a-z][a-z0-9+.-]*:\/\/\S+/gi, '<url>')
    .replace(/[^\s@]+@[^\s@]+/g, '<email>')
    .replace(/\d+/g, '0')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, RUM_MESSAGE_MAX);
}

/** Arquivo do erro: só o nome de um script do próprio site (`/_astro/x.js`); o resto, `externo`. */
export function normalizeErrorFile(filename: string, siteOrigin: string): string {
  if (!filename) {
    return 'inline';
  }
  try {
    const url = new URL(filename, siteOrigin);
    if (url.origin !== siteOrigin) {
      return 'externo';
    }
    const name = url.pathname.split('/').pop() ?? '';
    return /^[\w.-]{1,80}\.m?js$/.test(name) ? name : 'inline';
  } catch {
    return 'externo';
  }
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const hasOnlyKeys = (o: Record<string, unknown>, keys: readonly string[]) =>
  Object.keys(o).length === keys.length && keys.every((k) => k in o);

const num = (v: unknown, max: number): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max;
const int = (v: unknown, max: number): v is number => num(v, max) && Number.isInteger(v);
const intOrNone = (v: unknown, max: number): v is number => v === -1 || int(v, max);
const oneOf = (v: unknown, set: Set<string>): v is string => typeof v === 'string' && set.has(v);

type Raw = Record<string, unknown>;

/** Chaves e domínio de cada tipo de evento: chave a mais, a menos ou fora do domínio derruba. */
const SCHEMA: Record<RumEvent['t'], { keys: readonly string[]; valid: (raw: Raw) => boolean }> = {
  vital: {
    keys: ['t', 'page', 'name', 'value', 'rating', 'nav'],
    valid: (r) =>
      oneOf(r.name, VITALS) &&
      num(r.value, r.name === 'CLS' ? 100 : MAX_MS) &&
      oneOf(r.rating, RATINGS) &&
      oneOf(r.nav, NAVIGATIONS),
  },
  media: {
    keys: ['t', 'page', 'kind', 'count', 'maxMs', 'totalMs', 'bytes'],
    valid: (r) =>
      oneOf(r.kind, MEDIA_KIND_SET) &&
      int(r.count, MAX_COUNT) &&
      num(r.maxMs, MAX_MS) &&
      num(r.totalMs, MAX_MS * 10) &&
      num(r.bytes, MAX_BYTES),
  },
  longtask: {
    keys: ['t', 'page', 'count', 'totalMs', 'maxMs'],
    valid: (r) => int(r.count, MAX_COUNT) && num(r.totalMs, MAX_MS * 10) && num(r.maxMs, MAX_MS),
  },
  idle: {
    keys: ['t', 'page', 'windowMs', 'frames', 'framesMs', 'longtasks', 'animations'],
    valid: (r) =>
      num(r.windowMs, MAX_MS) &&
      intOrNone(r.frames, MAX_COUNT) &&
      num(r.framesMs, MAX_MS) &&
      int(r.longtasks, MAX_COUNT) &&
      int(r.animations, MAX_COUNT),
  },
  error: {
    keys: ['t', 'page', 'message', 'file', 'count'],
    valid: (r) =>
      typeof r.message === 'string' &&
      typeof r.file === 'string' &&
      /^[\w.-]{1,84}$/.test(r.file) &&
      int(r.count, MAX_COUNT),
  },
};

/** Um evento do esquema, ou `null`. */
export function parseEvent(raw: unknown): RumEvent | null {
  if (!isObject(raw) || !oneOf(raw.page, PAGES) || typeof raw.t !== 'string') {
    return null;
  }
  const schema = Object.hasOwn(SCHEMA, raw.t) ? SCHEMA[raw.t as RumEvent['t']] : undefined;
  if (!schema || !hasOnlyKeys(raw, schema.keys) || !schema.valid(raw)) {
    return null;
  }
  const event = raw as RumEvent;
  // A mensagem é normalizada de novo no Worker: o cliente não é confiável.
  return event.t === 'error' ? { ...event, message: normalizeErrorMessage(event.message) } : event;
}

/** O beacon inteiro, ou `null` se o envelope está fora do esquema; eventos inválidos caem. */
export function parseBeacon(raw: unknown): RumBeacon | null {
  if (
    !isObject(raw) ||
    !hasOnlyKeys(raw, ['v', 'events']) ||
    raw.v !== RUM_VERSION ||
    !Array.isArray(raw.events) ||
    raw.events.length === 0 ||
    raw.events.length > RUM_MAX_EVENTS
  ) {
    return null;
  }
  const events = raw.events.map(parseEvent).filter((e): e is RumEvent => e !== null);
  return { v: RUM_VERSION, events };
}

/** O data point de um evento (esquema `gabi_rum` no ADR 015). `weight` = `1/amostragem`. */
export function rumPoint(event: RumEvent, weight: number): DataPoint {
  const indexes = [event.page];
  switch (event.t) {
    case 'vital':
      return {
        indexes,
        blobs: ['vital', event.page, event.name, event.rating, event.nav],
        doubles: [event.value, weight],
      };
    case 'media':
      return {
        indexes,
        blobs: ['media', event.page, event.kind],
        doubles: [event.count, event.maxMs, event.totalMs, event.bytes, weight],
      };
    case 'longtask':
      return {
        indexes,
        blobs: ['longtask', event.page],
        doubles: [event.count, event.totalMs, event.maxMs, weight],
      };
    case 'idle':
      return {
        indexes,
        blobs: ['idle', event.page],
        doubles: [
          event.windowMs,
          event.frames,
          event.framesMs,
          event.longtasks,
          event.animations,
          weight,
        ],
      };
    case 'error':
      return {
        indexes,
        blobs: ['error', event.page, event.message, event.file],
        doubles: [event.count, weight],
      };
  }
}

/** O que a rota usa do binding de rate limiting do Workers (`ratelimits` no `wrangler.jsonc`). */
export interface RateLimiter {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

export interface RumDeps {
  config: RumConfig;
  /** Dataset `gabi_rum`; ausente = nada gravado. */
  dataset?: MetricsDataset;
  /** Limite por IP; ausente = sem limite (dev, E2E). */
  limiter?: RateLimiter;
}

const reply = (status: number) =>
  new Response(null, { status, headers: { 'cache-control': 'no-store' } });

/** Lê o corpo até `max` bytes; `null` se passar. */
async function readLimited(request: Request, max: number): Promise<string | null> {
  const declared = Number(request.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > max) {
    return null;
  }
  if (!request.body) {
    return '';
  }
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

/**
 * `POST /api/rum`: desligado = 404; `Origin` diferente do site = 403; corpo grande = 413; acima
 * do limite por IP = 429; fora do esquema = 400; senão grava um ponto por evento válido e
 * responde 204. Falha do WAE é engolida (`recordSafely`).
 */
export async function handleRum(request: Request, deps: RumDeps): Promise<Response> {
  const { config, dataset, limiter } = deps;
  if (!config.enabled) {
    return reply(404);
  }
  if (request.method !== 'POST') {
    return reply(405);
  }
  const origin = new URL(request.url).origin;
  if (request.headers.get('origin') !== origin) {
    return reply(403);
  }
  const text = await readLimited(request, RUM_MAX_BYTES);
  if (text === null) {
    return reply(413);
  }
  if (limiter) {
    // O IP só é a chave do limite: fica em memória e nunca vai para o ponto.
    const key = request.headers.get('cf-connecting-ip') ?? 'sem-ip';
    try {
      const { success } = await limiter.limit({ key });
      if (!success) {
        return reply(429);
      }
    } catch {
      // Limite indisponível: segue, como a métrica que falha.
    }
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return reply(400);
  }
  const beacon = parseBeacon(raw);
  if (!beacon) {
    return reply(400);
  }
  const weight = config.sample > 0 ? 1 / config.sample : 0;
  for (const event of beacon.events) {
    recordSafely(dataset, rumPoint(event, weight));
  }
  return reply(204);
}
