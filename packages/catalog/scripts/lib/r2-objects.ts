/**
 * Leitura e escrita de objetos do R2 pela API REST da Cloudflare, para a cópia do bucket entre
 * contas (#681). Cada lado tem o próprio token (`R2Endpoint`), e nada aqui lê o
 * `CLOUDFLARE_API_TOKEN` do ambiente: quem chama diz qual conta é qual.
 *
 * Os campos vêm das páginas List Objects e Get Object da referência da API da Cloudflare, **lidas
 * pelo agente** em 11/12/2026 (exceção temporária da regra de fontes externas, só na #681,
 * `docs/agents/issue-tracker.md`): https://developers.cloudflare.com/api/r2/objects/methods/list/
 * e https://developers.cloudflare.com/api/r2/objects/methods/get/ (a versão em Markdown delas,
 * `index.md` no mesmo caminho, se diz da versão "2027-04-01.air" e cita como origem o host
 * `docs.cf-api-docs.workers.dev`). Por isso a leitura é desconfiada: uma resposta fora do formato
 * esperado termina com erro em vez de virar um objeto pela metade, e a lista é lida de dois jeitos
 * (`cursor` e `start_after`), que têm de dar o mesmo resultado. A prova final de que a cópia está
 * certa não depende desta leitura: o `verify` relê cada objeto e compara os bytes com o backup.
 *
 * Não existe função de apagar aqui: a cópia nunca apaga nada, em nenhum dos dois lados.
 */

import { toArrayBuffer } from './r2.ts';

const API = 'https://api.cloudflare.com/client/v4';

/** Uma conta, um bucket e o token daquele lado. */
export type R2Endpoint = { accountId: string; bucket: string; token: string };

/** Metadados HTTP de um objeto, como o List Objects os devolve (`contentType`, `cacheControl`…). */
export type HttpMetadata = Record<string, string>;

export type ListedObject = {
  key: string;
  size: number;
  /** O hex cru, sem aspas (a página diz que a lista não as põe; tiramos se vierem). */
  etag: string;
  lastModified: string | null;
  httpMetadata: HttpMetadata;
  customMetadata: Record<string, string>;
  storageClass: string;
  ssec: boolean;
};

/** Teto da paginação: bem acima de qualquer bucket do projeto (271 objetos em 01/12/2026). */
const MAX_PAGES = 10_000;

function bucketUrl(endpoint: R2Endpoint): string {
  return `${API}/accounts/${encodeURIComponent(endpoint.accountId)}/r2/buckets/${encodeURIComponent(endpoint.bucket)}/objects`;
}

/** A barra da chave vai literal; o resto, codificado (página Get Object). Igual ao `r2.ts`. */
export function objectUrl(endpoint: R2Endpoint, key: string): string {
  return `${bucketUrl(endpoint)}/${key.split('/').map(encodeURIComponent).join('/')}`;
}

function authHeaders(endpoint: R2Endpoint): Record<string, string> {
  return { Authorization: `Bearer ${endpoint.token}` };
}

function describe(endpoint: R2Endpoint): string {
  return `${endpoint.bucket} (conta ${endpoint.accountId})`;
}

/**
 * Nova tentativa quando a rede falha (#828). No ensaio da #683 o `fetch` caiu com `terminated` no
 * meio de um download, perto do fim dos 404, duas vezes, e o backup e o verify inteiros pararam.
 * Tenta de novo só o que é da rede: conexão cortada, tempo esgotado, 429 e 5xx. Um 4xx de
 * permissão e qualquer divergência de bytes, md5, sha256 ou cabeçalho continuam parando tudo.
 * Exportado para os testes trocarem as esperas.
 */
export const retryPolicy = {
  attempts: 3,
  /** Espera antes da 2ª e da 3ª tentativa. */
  delaysMs: [2_000, 8_000],
  /** Teto por requisição, com o corpo: uma conexão parada falha e é repetida (vídeo de ~52 MB). */
  timeoutMs: 300_000,
};

/** Status que valem outra tentativa. */
class RetryableStatus extends Error {}

function isNetworkFailure(error: unknown): boolean {
  if (error instanceof RetryableStatus) {
    return true;
  }
  // O undici rejeita com TypeError ("fetch failed", "terminated"); o tempo esgotado do
  // AbortSignal vem como DOMException TimeoutError (ou AbortError).
  if (error instanceof TypeError) {
    return true;
  }
  const name = (error as { name?: unknown } | null)?.name;
  return name === 'TimeoutError' || name === 'AbortError';
}

function failIfRetryableStatus(res: Response, label: string): void {
  if (res.status === 429 || res.status >= 500) {
    throw new RetryableStatus(`${label}: HTTP ${res.status}`);
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Roda `attempt` (que faz o fetch e lê o corpo inteiro) com nova tentativa em falha de rede. */
async function withRetry<T>(
  label: string,
  attempt: (signal: AbortSignal) => Promise<T>
): Promise<T> {
  for (let tryNumber = 1; ; tryNumber += 1) {
    try {
      return await attempt(AbortSignal.timeout(retryPolicy.timeoutMs));
    } catch (error) {
      if (!isNetworkFailure(error) || tryNumber >= retryPolicy.attempts) {
        if (isNetworkFailure(error)) {
          const reason = error instanceof Error ? error.message : String(error);
          throw new Error(`${label}: falha de rede em ${tryNumber} tentativas (${reason})`);
        }
        throw error;
      }
      const reason = error instanceof Error ? error.message : String(error);
      console.warn(
        `${label}: ${reason}; tentando de novo (${tryNumber + 1}/${retryPolicy.attempts})…`
      );
      await sleep(retryPolicy.delaysMs[tryNumber - 1] ?? 0);
    }
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Um mapa de strings, ou erro: um valor que não é string não pode ser copiado sem perda. */
function stringMap(value: unknown, field: string, key: string): Record<string, string> {
  if (value === undefined || value === null) {
    return {};
  }
  if (!isRecord(value)) {
    throw new Error(`${field} de ${JSON.stringify(key)} não é um objeto`);
  }
  const out: Record<string, string> = {};
  for (const [name, entry] of Object.entries(value)) {
    if (typeof entry !== 'string') {
      throw new Error(`${field}.${name} de ${JSON.stringify(key)} não é texto`);
    }
    out[name] = entry;
  }
  return out;
}

/** Um item do `result` do List Objects, validado. Exportado para os testes. */
export function parseListedObject(raw: unknown): ListedObject {
  if (!isRecord(raw)) {
    throw new Error('item da lista não é um objeto');
  }
  const { key, size, etag } = raw;
  if (typeof key !== 'string' || key === '') {
    throw new Error('item da lista sem "key"');
  }
  if (typeof size !== 'number' || !Number.isSafeInteger(size) || size < 0) {
    throw new Error(`"size" inválido em ${JSON.stringify(key)}`);
  }
  if (typeof etag !== 'string' || etag === '') {
    throw new Error(`"etag" ausente em ${JSON.stringify(key)}`);
  }
  const storageClass = raw.storage_class ?? 'Standard';
  if (typeof storageClass !== 'string') {
    throw new Error(`"storage_class" inválido em ${JSON.stringify(key)}`);
  }
  const ssec = raw.ssec ?? false;
  if (typeof ssec !== 'boolean') {
    throw new Error(`"ssec" inválido em ${JSON.stringify(key)}`);
  }
  return {
    key,
    size,
    etag: etag.replace(/^"|"$/g, ''),
    lastModified: typeof raw.last_modified === 'string' ? raw.last_modified : null,
    httpMetadata: stringMap(raw.http_metadata, 'http_metadata', key),
    customMetadata: stringMap(raw.custom_metadata, 'custom_metadata', key),
    storageClass,
    ssec,
  };
}

type Page = { objects: ListedObject[]; truncated: boolean; cursor: string | null };

async function fetchPage(endpoint: R2Endpoint, params: Record<string, string>): Promise<Page> {
  const url = new URL(bucketUrl(endpoint));
  for (const [name, value] of Object.entries(params)) {
    url.searchParams.set(name, value);
  }
  // Sem seguir redirecionamento: o token nunca vai a outro host.
  const label = `List Objects de ${describe(endpoint)}`;
  const { res, text } = await withRetry(label, async (signal) => {
    const res = await fetch(url, { headers: authHeaders(endpoint), redirect: 'error', signal });
    failIfRetryableStatus(res, label);
    return { res, text: await res.text() };
  });
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new Error(`List Objects de ${describe(endpoint)}: HTTP ${res.status}, resposta sem JSON`);
  }
  if (!res.ok || !isRecord(body) || body.success !== true) {
    const errors = isRecord(body) ? JSON.stringify(body.errors ?? null) : '';
    throw new Error(`List Objects de ${describe(endpoint)}: HTTP ${res.status} ${errors}`.trim());
  }
  if (!Array.isArray(body.result)) {
    throw new Error(`List Objects de ${describe(endpoint)}: "result" não é uma lista`);
  }
  const info = isRecord(body.result_info) ? body.result_info : {};
  return {
    objects: body.result.map(parseListedObject),
    truncated: info.is_truncated === true,
    cursor: typeof info.cursor === 'string' && info.cursor !== '' ? info.cursor : null,
  };
}

function collect(seen: Map<string, ListedObject>, page: Page, endpoint: R2Endpoint): void {
  for (const object of page.objects) {
    if (seen.has(object.key)) {
      throw new Error(
        `List Objects de ${describe(endpoint)}: ${JSON.stringify(object.key)} veio duas vezes`
      );
    }
    seen.set(object.key, object);
  }
}

function lastKey(page: Page): string | null {
  return (
    page.objects
      .map((object) => object.key)
      .sort(compareKeys)
      .at(-1) ?? null
  );
}

/**
 * Uma página cheia sem `is_truncated` pode ser o fim exato da lista (100 objetos em páginas de 100)
 * ou uma lista cortada sem aviso. Pede o que vem depois da última chave: tem de vir vazio.
 */
async function assertListEnded(page: Page, perPage: number, endpoint: R2Endpoint): Promise<void> {
  const after = lastKey(page);
  if (page.truncated || page.objects.length < perPage || after === null) {
    return;
  }
  const next = await fetchPage(endpoint, { per_page: '1', start_after: after });
  if (next.objects.length > 0) {
    throw new Error(
      `List Objects de ${describe(endpoint)}: página cheia (${perPage}) sem "is_truncated", e há objetos depois dela; a lista veio cortada`
    );
  }
}

/** A lista inteira pelo `cursor`, em ordem de chave. */
export async function listByCursor(endpoint: R2Endpoint, perPage = 1000): Promise<ListedObject[]> {
  const seen = new Map<string, ListedObject>();
  let cursor: string | null = null;
  for (let pageIndex = 0; pageIndex < MAX_PAGES; pageIndex += 1) {
    const params: Record<string, string> = { per_page: String(perPage) };
    if (cursor) {
      params.cursor = cursor;
    }
    const page = await fetchPage(endpoint, params);
    collect(seen, page, endpoint);
    if (!page.truncated) {
      await assertListEnded(page, perPage, endpoint);
      return [...seen.values()].sort((a, b) => compareKeys(a.key, b.key));
    }
    if (!page.cursor || page.cursor === cursor) {
      throw new Error(`List Objects de ${describe(endpoint)}: lista cortada sem cursor novo`);
    }
    cursor = page.cursor;
  }
  throw new Error(`List Objects de ${describe(endpoint)}: mais de ${MAX_PAGES} páginas`);
}

/** A lista inteira pelo `start_after` (a última chave da página anterior), em ordem de chave. */
export async function listByStartAfter(
  endpoint: R2Endpoint,
  perPage = 100
): Promise<ListedObject[]> {
  const seen = new Map<string, ListedObject>();
  let after: string | null = null;
  for (let pageIndex = 0; pageIndex < MAX_PAGES; pageIndex += 1) {
    const params: Record<string, string> = { per_page: String(perPage) };
    if (after !== null) {
      params.start_after = after;
    }
    const page = await fetchPage(endpoint, params);
    collect(seen, page, endpoint);
    if (!page.truncated || page.objects.length === 0) {
      await assertListEnded(page, perPage, endpoint);
      return [...seen.values()].sort((a, b) => compareKeys(a.key, b.key));
    }
    const last = lastKey(page);
    if (last === null || last === after) {
      throw new Error(`List Objects de ${describe(endpoint)}: "start_after" não avançou`);
    }
    after = last;
  }
  throw new Error(`List Objects de ${describe(endpoint)}: mais de ${MAX_PAGES} páginas`);
}

/** Ordem de bytes da chave, a mesma do R2 (lexicográfica). */
export function compareKeys(a: string, b: string): number {
  return Buffer.compare(Buffer.from(a), Buffer.from(b));
}

/**
 * A lista do bucket, lida pelos dois caminhos de paginação. Se eles discordam em qualquer chave,
 * tamanho ou etag, a leitura da API está errada (ou o bucket mudou no meio): erro.
 */
export async function listAllObjects(endpoint: R2Endpoint): Promise<ListedObject[]> {
  const byCursor = await listByCursor(endpoint);
  const byStartAfter = await listByStartAfter(endpoint);
  const fingerprint = (objects: ListedObject[]) =>
    objects.map((object) => `${object.key}\u0000${object.size}\u0000${object.etag}`).join('\n');
  if (fingerprint(byCursor) !== fingerprint(byStartAfter)) {
    throw new Error(
      `List Objects de ${describe(endpoint)}: "cursor" (${byCursor.length}) e "start_after" (${byStartAfter.length}) dão listas diferentes`
    );
  }
  return byCursor;
}

/**
 * O que o Get Object devolve: os bytes e os cabeçalhos de metadado que vierem (a página diz que o
 * corpo vem "with metadata headers", sem nomeá-los). Os cabeçalhos são uma segunda fonte, fora da
 * lista: quando vêm, têm de bater com o `http_metadata` dela.
 */
export type FetchedObject = {
  bytes: Uint8Array;
  contentType: string | null;
  cacheControl: string | null;
};

export async function getObject(endpoint: R2Endpoint, key: string): Promise<FetchedObject> {
  const label = `Get Object ${JSON.stringify(key)} de ${describe(endpoint)}`;
  return withRetry(label, async (signal) => {
    const res = await fetch(objectUrl(endpoint, key), {
      headers: authHeaders(endpoint),
      redirect: 'error',
      signal,
    });
    failIfRetryableStatus(res, label);
    if (!res.ok) {
      throw new Error(`${label}: HTTP ${res.status}`);
    }
    // O corpo inteiro dentro da tentativa: a conexão do ensaio caiu no meio dele.
    return {
      bytes: new Uint8Array(await res.arrayBuffer()),
      contentType: res.headers.get('content-type'),
      cacheControl: res.headers.get('cache-control'),
    };
  });
}

/** Os metadados que a cópia sabe gravar. Outro campo no objeto de origem: a cópia recusa. */
export const COPYABLE_HTTP_METADATA = ['contentType', 'cacheControl'] as const;

/**
 * Grava um objeto com os mesmos cabeçalhos do `putViaRest` de `r2.ts` (`Content-Type` e
 * `Cache-Control`), mas só os que a origem tem: sem `cacheControl` na origem, o destino
 * também fica sem, em vez de ganhar o padrão da mídia.
 */
export async function putObjectExact(
  endpoint: R2Endpoint,
  key: string,
  body: Uint8Array,
  httpMetadata: HttpMetadata
): Promise<void> {
  const headers: Record<string, string> = {
    ...authHeaders(endpoint),
    'Content-Length': String(body.byteLength),
  };
  if (httpMetadata.contentType !== undefined) {
    headers['Content-Type'] = httpMetadata.contentType;
  }
  if (httpMetadata.cacheControl !== undefined) {
    // Manda o `Cache-Control` padrão, como o `wrangler r2 object put` (4.151.3) faz para este
    // endpoint. O `cf-r2-cache-control` foi ignorado sem erro no ensaio da #683, e os objetos
    // ficaram sem o metadado (#829). Quem prova que este grava é o `verify`.
    headers['Cache-Control'] = httpMetadata.cacheControl;
  }
  // Regravar os mesmos bytes e cabeçalhos é idempotente: repetir o PUT é seguro.
  const label = `PUT ${JSON.stringify(key)} em ${describe(endpoint)}`;
  await withRetry(label, async (signal) => {
    const res = await fetch(objectUrl(endpoint, key), {
      method: 'PUT',
      headers,
      body: toArrayBuffer(body),
      redirect: 'error',
      signal,
    });
    failIfRetryableStatus(res, label);
    if (!res.ok) {
      throw new Error(`${label}: HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
    }
    await res.body?.cancel();
  });
}
