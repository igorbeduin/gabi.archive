/**
 * Métricas de back do site no Workers Analytics Engine (#160, ADR 015).
 *
 * Um evento `request` por requisição SSR amostrada: tipo de página (sem slug), método, status,
 * duração até o fim do corpo e as leituras do R2 (quantas, bytes e tempo do `get`). Nada sensível:
 * nem IP, nem cookie, nem e-mail, nem o caminho exato. Gravar nunca bloqueia nem derruba a
 * resposta (`writeDataPoint` é síncrono e o erro é engolido). Sem o binding `GABI_BACKEND`, nada
 * é gravado.
 */
import type { DbBucket, DbReader } from '@gabi/catalog/fetch';
import { siteEnvOf } from './site-env';

// `DataPoint`, `MetricsDataset` e `recordSafely` têm uma cópia igual em
// `apps/admin/functions/lib/metrics.ts`: mudar uma é mudar a outra (ADR 015, "Duas cópias do
// contrato mínimo", #213; `tests/unit/metrics-contract.test.ts` do site confere).
export interface DataPoint {
  indexes: string[];
  blobs: string[];
  doubles: number[];
}

/** O que o site usa do binding do Analytics Engine. */
export interface MetricsDataset {
  writeDataPoint(point: DataPoint): void;
}

/** Leituras do R2 numa requisição. */
export interface R2Stats {
  reads: number;
  bytes: number;
  /** Soma do tempo das leituras de documento (`get` + corpo); com leituras em paralelo, pode passar do tempo de parede. */
  ms: number;
  /** Tempo da leitura do índice do banco (`db.json`). */
  indexMs: number;
}

/** Documento do índice do banco (ADR 010). */
const INDEX_DOCUMENT = 'db.json';

/** Primeiro segmento das páginas do site (`src/pages`); o resto vira `outra`. */
const PAGES = new Set([
  'about',
  'archive',
  'branding',
  'colagens',
  'contato',
  'trabalhos',
  'showcase',
  '404',
]);

/** Tipo de página, sem o idioma, sem slug e sem query: `home`, `showcase`, `outra`… */
export function pageTypeOf(pathname: string): string {
  const parts = pathname.split('/').filter(Boolean);
  if (parts[0] === 'en') {
    parts.shift();
  }
  const first = parts[0];
  if (first === undefined) {
    return 'home';
  }
  return PAGES.has(first) ? first : 'outra';
}

const METHODS = new Set(['GET', 'HEAD', 'POST']);

/** Bucket que conta as leituras (quantas e bytes) sem mudar o resultado. */
export function countingBucket(bucket: DbBucket, stats: R2Stats): DbBucket {
  return {
    async get(key) {
      stats.reads += 1;
      const object = await bucket.get(key);
      const size = (object as { size?: unknown } | null)?.size;
      stats.bytes += typeof size === 'number' ? size : 0;
      return object;
    },
  };
}

/**
 * Leitor do banco que mede o tempo de cada documento (o `get` e o corpo, `json()`), com o índice
 * (`db.json`) à parte, sem mudar o resultado nem os erros.
 */
export function timedReader(
  reader: DbReader,
  stats: R2Stats,
  now: () => number = Date.now
): DbReader {
  return async (documentPath) => {
    const started = now();
    try {
      return await reader(documentPath);
    } finally {
      const ms = now() - started;
      stats.ms += ms;
      if (documentPath === INDEX_DOCUMENT) {
        stats.indexMs += ms;
      }
    }
  };
}

export function requestPoint(input: {
  pathname: string;
  method: string;
  /** Host da requisição: dá o ambiente (`beta` | `production`, #515), o último blob. */
  host: string;
  status: number;
  durationMs: number;
  r2: R2Stats;
  /** Inverso da taxa de amostragem: cada ponto vale `weight` requisições. */
  weight?: number;
}): DataPoint {
  const page = pageTypeOf(input.pathname);
  const method = METHODS.has(input.method) ? input.method : 'OUTRO';
  return {
    indexes: [page],
    blobs: ['request', page, method, siteEnvOf(input.host)],
    doubles: [
      input.status,
      input.durationMs,
      input.r2.reads,
      input.r2.bytes,
      input.r2.ms,
      input.r2.indexMs,
      input.weight ?? 1,
    ],
  };
}

/** Taxa de `outra` e `404` (bots e scanners): no máximo 10%, para não gastar a cota da conta. */
export const NOISE_RATE = 0.1;

/**
 * Taxa de amostragem de uma requisição: a de `GABI_METRICS_SAMPLE` (0 a 1; ausente, vazia ou
 * inválida = 1) e, para `outra` e `404`, no máximo `NOISE_RATE` (ADR 015, "Orçamento"). Uma resposta
 * 404 de outro tipo de página também fica no teto (ver `withRequestMetrics`).
 */
export function sampleRate(pathname: string, configured: string | undefined): number {
  const raw = configured?.trim();
  const parsed = Number(raw);
  const base = raw && Number.isFinite(parsed) ? Math.min(Math.max(parsed, 0), 1) : 1;
  const page = pageTypeOf(pathname);
  return page === 'outra' || page === '404' ? Math.min(base, NOISE_RATE) : base;
}

/** Grava sem nunca lançar: métrica perdida é melhor que página quebrada. */
export function recordSafely(dataset: MetricsDataset | undefined, point: DataPoint): void {
  if (!dataset) {
    return;
  }
  try {
    dataset.writeDataPoint(point);
  } catch {
    // O WAE falhou: segue sem a métrica.
  }
}

/** Requisições já medidas: a página de erro do Astro roda o middleware de novo com outro `locals`. */
const measured = new WeakSet<object>();

/**
 * Se esta passada do middleware deve medir: não numa segunda passada da mesma requisição, seja um
 * `Astro.rewrite` (mesmo `locals`) ou a página de erro do Astro (mesmo `Request`).
 */
export function firstPass(request: object, locals: { metricsStats?: R2Stats }): boolean {
  if (locals.metricsStats !== undefined || measured.has(request)) {
    return false;
  }
  measured.add(request);
  return true;
}

/**
 * Mede `run` e grava o evento `request` **quando o corpo termina**: o Astro faz streaming, e as
 * leituras do banco nos componentes acontecem depois de `run()` resolver. Sem corpo, grava na
 * hora. Se `run` lança, ou o corpo dá erro no meio, grava status 500 e o erro segue. Amostrado por
 * `rate` (0 a 1), decidido depois de `run()`: um 404 fica no máximo em `NOISE_RATE`, qualquer que
 * seja a URL. O ponto leva o peso `1/taxa`.
 */
export async function withRequestMetrics(
  request: { pathname: string; method: string; host: string },
  dataset: MetricsDataset | undefined,
  stats: R2Stats,
  run: () => Promise<Response>,
  options: { rate?: number; now?: () => number; random?: () => number } = {}
): Promise<Response> {
  const { rate = 1, now = Date.now, random = Math.random } = options;
  const started = now();
  let effective = rate;
  let sampled = false;
  const record = (status: number) => {
    if (!sampled) {
      return;
    }
    sampled = false;
    recordSafely(
      dataset,
      requestPoint({
        ...request,
        status,
        durationMs: now() - started,
        r2: stats,
        weight: 1 / effective,
      })
    );
  };
  const decide = (status: number) => {
    effective = status === 404 ? Math.min(rate, NOISE_RATE) : rate;
    sampled = dataset !== undefined && effective > 0 && random() < effective;
  };
  let response: Response;
  try {
    response = await run();
  } catch (err) {
    decide(500);
    record(500);
    throw err;
  }
  const { status } = response;
  decide(status);
  if (!sampled || !response.body) {
    record(status);
    return response;
  }
  const reader = response.body.getReader();
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { done, value } = await reader.read();
        if (done) {
          record(status);
          controller.close();
          return;
        }
        controller.enqueue(value);
      } catch (err) {
        record(500);
        controller.error(err);
      }
    },
    cancel(reason) {
      return reader.cancel(reason);
    },
  });
  return new Response(body, response);
}
