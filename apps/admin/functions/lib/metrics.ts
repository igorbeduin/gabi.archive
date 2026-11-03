/**
 * Métricas de back do admin no Workers Analytics Engine (#160, ADR 015).
 *
 * Um evento `admin` por operação que grava ou apaga (`save`, `delete`, `prune`, `reindex`,
 * `upload`): duração, status, sucesso ou erro e itens afetados. Leituras (GET, `db/check`) não
 * entram. Nada sensível: nem e-mail do Access, nem IP, nem chave de objeto, nem conteúdo. Gravar
 * nunca bloqueia nem derruba a resposta; os itens são lidos da resposta depois, no `waitUntil`.
 * Sem o binding `GABI_BACKEND`, nada é gravado.
 */

// `DataPoint`, `MetricsDataset` e `recordSafely` têm uma cópia igual em
// `apps/web/src/lib/metrics.ts`: mudar uma é mudar a outra (ADR 015, "Duas cópias do contrato
// mínimo", #213; `tests/unit/metrics-contract.test.ts` do site confere).
export interface DataPoint {
  indexes: string[];
  blobs: string[];
  doubles: number[];
}

/** O que o admin usa do binding do Analytics Engine. */
export interface MetricsDataset {
  writeDataPoint(point: DataPoint): void;
}

export type AdminOp = 'save' | 'delete' | 'prune' | 'reindex' | 'upload';

/** A operação de uma requisição do admin, ou `null` se ela não grava nem apaga. */
export function opOf(method: string, pathname: string): AdminOp | null {
  if (method === 'POST' && pathname === '/api/media/prune') {
    return 'prune';
  }
  if (method === 'POST' && pathname === '/api/media/upload') {
    return 'upload';
  }
  if (method === 'POST' && pathname === '/api/db/reindex') {
    return 'reindex';
  }
  if (
    method === 'PUT' &&
    /^\/api\/(?:catalogs\/[^/]+|config\/site|showcase\/[^/]+)$/.test(pathname)
  ) {
    return 'save';
  }
  if (method === 'DELETE' && /^\/api\/(?:media|showcase\/[^/]+)$/.test(pathname)) {
    return 'delete';
  }
  return null;
}

/** Operações cujo corpo diz quantos itens foram afetados; as outras afetam 1. */
const COUNTED: ReadonlySet<AdminOp> = new Set(['prune', 'reindex']);

/** Itens afetados pela resposta de sucesso; `-1` quando a rota não informa. */
export function itemsOf(op: AdminOp, body: unknown): number {
  const data = (body ?? {}) as Record<string, unknown>;
  if (op === 'prune') {
    return Array.isArray(data.deleted) ? data.deleted.length : -1;
  }
  if (op === 'reindex') {
    return typeof data.projects === 'number' && typeof data.archive === 'number'
      ? data.projects + data.archive
      : -1;
  }
  return 1;
}

/** O corpo diz que a operação falhou em parte (o `prune` responde 200 com `failed`). */
function partialFailure(body: unknown): boolean {
  const failed = (body as { failed?: unknown } | null)?.failed;
  return Array.isArray(failed) && failed.length > 0;
}

export function adminPoint(
  op: AdminOp,
  status: number,
  durationMs: number,
  items: number,
  failed = false
): DataPoint {
  const ok = status >= 200 && status < 300 && !failed;
  return {
    indexes: [op],
    blobs: ['admin', op, ok ? 'ok' : 'erro'],
    doubles: [durationMs, status, ok ? items : 0],
  };
}

/** Grava sem nunca lançar: métrica perdida é melhor que operação quebrada. */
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

/**
 * Mede a operação e grava o evento. Para `prune` e `reindex`, o corpo (itens afetados, falha
 * parcial) é lido de um clone depois de responder, no `waitUntil`; sem `waitUntil`, grava na hora
 * com `-1`. As outras operações gravam na hora, com 1 item. Se `run` lança, grava o erro (status
 * 500) e o erro segue.
 */
export async function withAdminMetrics(
  op: AdminOp,
  dataset: MetricsDataset | undefined,
  run: () => Promise<Response>,
  waitUntil: ((promise: Promise<unknown>) => void) | undefined,
  now: () => number = Date.now
): Promise<Response> {
  const started = now();
  let response: Response;
  try {
    response = await run();
  } catch (err) {
    recordSafely(dataset, adminPoint(op, 500, now() - started, 0));
    throw err;
  }
  const durationMs = now() - started;
  const ok = response.status >= 200 && response.status < 300;
  if (!dataset || !ok || !COUNTED.has(op)) {
    recordSafely(dataset, adminPoint(op, response.status, durationMs, ok ? 1 : 0));
    return response;
  }
  if (!waitUntil) {
    recordSafely(dataset, adminPoint(op, response.status, durationMs, -1));
    return response;
  }
  const copy = response.clone();
  waitUntil(
    copy
      .json()
      .catch(() => null)
      .then((body) =>
        recordSafely(
          dataset,
          adminPoint(op, response.status, durationMs, itemsOf(op, body), partialFailure(body))
        )
      )
  );
  return response;
}
