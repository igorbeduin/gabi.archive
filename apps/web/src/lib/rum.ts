/**
 * RUM do site público (#161, ADR 015, dataset `gabi_rum`): o esquema fechado do beacon que o
 * navegador manda para `POST /api/rum`, a validação no Worker e a rota em si.
 *
 * Puro (sem `astro:*` nem `cloudflare:*`): o cliente (`rum-client.ts`) usa os mesmos tipos e a
 * mesma normalização, e os testes chamam `handleRum` direto. Nada sensível: nem IP, nem cookie,
 * nem identificador, nem o caminho exato (só o tipo de página). O IP só serve de chave do limite
 * de taxa, em memória.
 */
import { type DataPoint, type MetricsDataset, recordSafely } from './metrics';
import { type SiteEnv, siteEnvOf } from './site-env';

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
/** Quanto da mensagem bruta entra na normalização. */
const RUM_MESSAGE_INPUT_MAX = 512;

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
      /** Long tasks na janela; `-1` = navegador sem suporte. */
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
  /**
   * Aceitar beacons sem o binding de limite (`RUM_ALLOW_NO_LIMIT=true`): só o E2E local. Sem isso,
   * a rota ligada sem `RUM_LIMITER` recusa tudo (falha fechada).
   */
  allowNoLimit: boolean;
}

/** `RUM_ENABLED` só liga com `true`; `RUM_SAMPLE` vai de 0 a 1 (ausente ou inválida = 10%). */
export function rumConfig(env: {
  RUM_ENABLED?: string;
  RUM_SAMPLE?: string;
  RUM_ALLOW_NO_LIMIT?: string;
}): RumConfig {
  const raw = env.RUM_SAMPLE?.trim();
  const parsed = Number(raw);
  const sample =
    raw && Number.isFinite(parsed) ? Math.min(Math.max(parsed, 0), 1) : RUM_DEFAULT_SAMPLE;
  return {
    enabled: env.RUM_ENABLED?.trim() === 'true',
    sample,
    allowNoLimit: env.RUM_ALLOW_NO_LIMIT?.trim() === 'true',
  };
}

/** A amostragem que o layout põe no HTML, ou `null` com o RUM desligado (nada no HTML). */
export function rumSampleForPage(env: {
  RUM_ENABLED?: string;
  RUM_SAMPLE?: string;
}): number | null {
  const config = rumConfig(env);
  return config.enabled ? config.sample : null;
}

/** Corta em `max` unidades UTF-16 sem deixar meio par surrogate no fim (#322). */
function sliceWhole(text: string, max: number): string {
  const head = text.slice(0, max);
  return /[\uD800-\uDBFF]$/.test(head) ? head.slice(0, -1) : head;
}

/**
 * O que some do texto: caracteres de controle e de formatação invisíveis (`\u200B`, `\u2060`), fora
 * os espaços, e os brancos visuais que não são `\s` (#442): os ignoráveis por padrão (`\p{DI}`: os
 * preenchedores Hangul U+115F, U+1160, U+3164 e U+FFA0, o U+FEFF, os seletores de variação) e o
 * Braille em branco (U+2800). Sumir em vez de virar espaço só junta termos, o que nunca solta dado.
 */
const INVISIBLE = /[^\P{C}\s]|[\p{DI}\u2800]/gu;

/** O que o NFKC leva a `@` (`＠`, `﹫`) conta como `@`, porque o corte vem antes do NFKC. */
const AT_SIGN = /[@\uFF20\uFE6B]/;
const TERM_CHAR = /[^\s@\uFF20\uFE6B]/;

/**
 * Onde começa o último termo do corte, com a parte local antes de um `@` espaçado (`maria @`,
 * `maria @ x`). Equivale a tirar, do fim para o começo, espaços, um termo e cada `@` com os
 * espaços e o termo antes dele.
 *
 * Passada única de trás para a frente (#645): a expressão de antes não tinha âncora no início e,
 * em 512 caracteres, custava ~1,8 ms por mensagem (~80 % da `normalizeErrorMessage`). No Worker a
 * mensagem tem até 120 caracteres, mas o NFKC a alonga (`ﷺ` vira 15) e um beacon traz até 24.
 */
export function trailingTermStart(text: string): number {
  let start = text.length;
  const skipBack = (chars: RegExp) => {
    while (start > 0 && chars.test(text[start - 1])) {
      start -= 1;
    }
  };
  skipBack(/\s/);
  skipBack(TERM_CHAR);
  while (start > 0 && AT_SIGN.test(text[start - 1])) {
    start -= 1;
    skipBack(/\s/);
    skipBack(TERM_CHAR);
  }
  return start;
}

/**
 * Corta a entrada em `RUM_MESSAGE_INPUT_MAX` sem deixar um termo pela metade no fim: o resto de
 * um e-mail partido logo depois do `@` (`maria.souza@`) escaparia da expressão de e-mail. Também
 * tira o último termo quando o texto cortado continua com um `@` depois de espaços (`maria @x`),
 * mesmo com o corte no meio ou no fim desses espaços: a junção em volta do `@` não o alcançaria.
 * O termo tirado leva junto um par surrogate que o corte partiria. Espera a entrada já sem os
 * invisíveis, que separariam o espaço do `@`.
 */
function clipInput(message: string): string {
  if (message.length <= RUM_MESSAGE_INPUT_MAX) {
    return message;
  }
  const head = sliceWhole(message, RUM_MESSAGE_INPUT_MAX);
  const atSign = /\s*[@\uFF20\uFE6B]/y;
  atSign.lastIndex = RUM_MESSAGE_INPUT_MAX;
  const endsTerm = /\s/.test(message[RUM_MESSAGE_INPUT_MAX]) && !atSign.test(message);
  return endsTerm ? head : head.slice(0, trailingTermStart(head));
}

/**
 * Mensagem de erro sem dado do visitante: URLs, e-mails, caminhos e números (em qualquer sistema
 * de numeração) saem, marcação e caracteres de controle também, espaços colapsam, e o texto é
 * cortado em `RUM_MESSAGE_MAX`. A entrada é cortada antes das expressões (`clipInput`): uma
 * mensagem enorme sem espaços custaria tempo quadrático nelas. Depois do corte, o NFKC leva as
 * variantes de compatibilidade à forma comum (`＠` e `﹫` → `@`, `²`, `①` e `１` → dígitos,
 * `Ⅻ` → `XII`), fechando a classe em vez de listar caractere por caractere (#287). O NFKC vale
 * termo a termo e tira os espaços que ele mesmo cria (`¨` → espaço + marca combinante, `ﷺ` →
 * frase): senão partiria um e-mail ou caminho e a parte local escaparia das expressões. Como o
 * NFKC pode alongar o texto, a entrada é cortada de novo, com a mesma regra.
 *
 * E-mail (#322): os invisíveis saem antes do corte, os espaços em volta do `@` (comum, NBSP, U+3000,
 * todo `\p{Zs}`) somem, e todo termo com `@` vira `[email]`, com quantos `@` tiver. A marcação
 * (`<>"'` e crase) sai antes das expressões, e uma marca combinante solta antes do `@` conta como
 * espaço (#442): `maria "@" x` e `maria \u0301@x` não deixam a parte local. Caminho (#442): conta como
 * barra o que o NFKC não dobra para `/` (U+2215, U+2044, U+29F8). A barra invertida sai só pela
 * expressão de caminho, que leva todo termo com ela.
 *
 * Limites (#442), sem regra segura porque não dá para saber onde o nome acaba: um caminho com
 * espaço só troca a parte antes do espaço (`/Users/Maria Souza` → `[caminho] Souza`), e um nome
 * antes de um e-mail fica (`Maria Souza <maria@x.com>` → `Maria Souza [email]`). No corte da
 * entrada, uma marca combinante solta entre o espaço e o `@` ainda separa a parte local.
 *
 * Idempotente
 * (`f(f(x)) === f(x)`, o Worker normaliza de novo o que o cliente já normalizou): os dígitos
 * colapsam depois da limpeza da marcação, que pode juntá-los; o NFC no fim compõe a marca
 * combinante que o NFKC do termo deixou solta (`a¨b`); e o corte final não parte par surrogate
 * nem deixa espaço no fim.
 */
export function normalizeErrorMessage(message: string): string {
  const terms = clipInput(
    // Os invisíveis saem antes do corte (passada linear, sem o custo que o corte evita).
    clipInput(message.replace(INVISIBLE, '')).replace(/\S+/g, (term) =>
      term.normalize('NFKC').replace(/\s+/g, '')
    )
  );
  const clean = terms
    // Texto livre para quem lê o dataset: sem marcação. Antes das expressões, para não separar a
    // parte local do `@` (`maria "@" x`).
    .replace(/[<>"'`]/g, '')
    .replace(/[\s\p{M}]*@\s*/gu, '@')
    .replace(/[a-z][a-z0-9+.-]*:\/\/\S+/gi, '[url]')
    .replace(/\S+/g, (term) => (term.includes('@') ? '[email]' : term))
    .replace(/\S*[/\\\u2215\u2044\u29F8]\S*/g, '[caminho]')
    // Defesa: os invisíveis já saíram antes do corte; aqui, o que algum mapeamento devolvesse.
    .replace(INVISIBLE, '')
    .replace(/\p{N}+/gu, '0')
    .replace(/\s+/g, ' ')
    .trim()
    .normalize('NFC');
  return sliceWhole(clean, RUM_MESSAGE_MAX).trimEnd();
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
      intOrNone(r.longtasks, MAX_COUNT) &&
      int(r.animations, MAX_COUNT),
  },
  error: {
    keys: ['t', 'page', 'message', 'file', 'count'],
    valid: (r) =>
      typeof r.message === 'string' &&
      // Um cliente de verdade manda a mensagem já normalizada (até 120 caracteres).
      r.message.length <= RUM_MESSAGE_MAX &&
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

/** Chave de repetição: o cliente manda no máximo um evento por chave. */
const eventKey = (e: RumEvent): string => {
  switch (e.t) {
    case 'vital':
      return `vital:${e.name}`;
    case 'media':
      return `media:${e.page}:${e.kind}`;
    case 'longtask':
      return `longtask:${e.page}`;
    case 'idle':
      return 'idle';
    case 'error':
      return `error:${e.page}:${e.message}:${e.file}`;
  }
};

/** Erros distintos por beacon, no máximo (o cliente guarda até 5 por visita). */
export const RUM_MAX_ERRORS = 5;

/**
 * O que um cliente de verdade manda, no máximo: um evento por chave (o último vale) e até 5
 * erros. Um beacon forjado com 24 eventos iguais vira um ponto só.
 */
export function capEvents(events: RumEvent[]): RumEvent[] {
  const byKey = new Map<string, RumEvent>();
  for (const event of events) {
    byKey.set(eventKey(event), event);
  }
  let errors = 0;
  return [...byKey.values()].filter((e) => e.t !== 'error' || ++errors <= RUM_MAX_ERRORS);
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
  return { v: RUM_VERSION, events: capEvents(events) };
}

/**
 * O data point de um evento (esquema `gabi_rum` no ADR 015). `weight` = `1/amostragem`. O último
 * blob é o ambiente (`beta` | `production`, #515), no fim para não mudar a posição dos blobs que os
 * painéis já leem.
 */
export function rumPoint(event: RumEvent, weight: number, env: SiteEnv): DataPoint {
  const point = rumEventPoint(event, weight);
  return { ...point, blobs: [...point.blobs, env] };
}

function rumEventPoint(event: RumEvent, weight: number): DataPoint {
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
  /** Limite por IP; ausente = 503 (falha fechada), salvo `allowNoLimit` (E2E). */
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
 * O limite por IP: o status da recusa, ou `null` para seguir. Sem o binding, recusa (503, falha
 * fechada) salvo no E2E (`allowNoLimit`); o binding que falha numa chamada deixa seguir.
 */
async function rateLimitStatus(request: Request, deps: RumDeps): Promise<number | null> {
  const { limiter } = deps;
  if (!limiter) {
    return deps.config.allowNoLimit ? null : 503;
  }
  // O IP só é a chave do limite: fica em memória e nunca vai para o ponto.
  const key = request.headers.get('cf-connecting-ip') ?? 'sem-ip';
  try {
    const { success } = await limiter.limit({ key });
    return success ? null : 429;
  } catch {
    return null;
  }
}

/** O JSON do corpo, ou `undefined` se não é JSON. */
function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/**
 * `POST /api/rum`: desligado = 404; `Origin` diferente do site = 403; corpo grande = 413; sem o
 * binding do limite (fora do E2E) = 503; acima do limite por IP = 429; fora do esquema = 400;
 * senão grava um ponto por evento válido e responde 204. Falha do WAE é engolida.
 */
export async function handleRum(request: Request, deps: RumDeps): Promise<Response> {
  const { config, dataset } = deps;
  if (!config.enabled) {
    return reply(404);
  }
  if (request.method !== 'POST') {
    return reply(405);
  }
  if (request.headers.get('origin') !== new URL(request.url).origin) {
    return reply(403);
  }
  const text = await readLimited(request, RUM_MAX_BYTES);
  if (text === null) {
    return reply(413);
  }
  const limited = await rateLimitStatus(request, deps);
  if (limited !== null) {
    return reply(limited);
  }
  const beacon = parseBeacon(parseJson(text));
  if (!beacon) {
    return reply(400);
  }
  const weight = config.sample > 0 ? 1 / config.sample : 0;
  const env = siteEnvOf(new URL(request.url).hostname);
  for (const event of beacon.events) {
    recordSafely(dataset, rumPoint(event, weight, env));
  }
  return reply(204);
}
