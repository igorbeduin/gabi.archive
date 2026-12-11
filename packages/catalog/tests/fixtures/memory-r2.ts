/**
 * Um R2 em memória atrás de um `fetch` falso, no formato da API REST de objetos que a cópia do
 * bucket usa (#681): List Objects com `per_page`, `cursor` e `start_after`, Get Object, PUT com
 * `Content-Type` e `Cache-Control` (o `cf-r2-cache-control` é ignorado, como no ensaio da #683, #829),
 * e DELETE. Também serve uma URL pública (`publicHost`)
 * para o `verify --public-base`.
 *
 * `faults` liga defeitos que a cópia tem de pegar: bytes trocados no GET, metadado perdido no PUT,
 * lista cortada sem `is_truncated`, mudança na origem entre duas listas, CORS ausente.
 */
import { createHash } from 'node:crypto';

const API = /^\/client\/v4\/accounts\/([^/]+)\/r2\/buckets\/([^/]+)\/objects(?:\/(.+))?$/;

type StoredObject = {
  bytes: Uint8Array;
  httpMetadata: Record<string, string>;
  customMetadata: Record<string, string>;
  storageClass: string;
  lastModified: string;
};

export type MemoryR2Options = {
  publicHost?: string;
  /** `<conta>/<bucket>` que a URL pública serve. */
  publicBucket?: string;
  /** Só aceita o token `token-<conta>` de cada conta (token trocado entre contas vira 403). */
  requireAuth?: boolean;
};

const md5 = (bytes: Uint8Array) => createHash('md5').update(bytes).digest('hex');
const compareKeys = (a: string, b: string) => Buffer.compare(Buffer.from(a), Buffer.from(b));
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const failure = (status: number, message: string) =>
  json({ success: false, errors: [{ code: 10000, message }], messages: [], result: null }, status);
const decodeKey = (raw: string) => raw.split('/').map(decodeURIComponent).join('/');

function requestOf(input: RequestInfo | URL, init: RequestInit) {
  const url = new URL(input instanceof Request ? input.url : String(input));
  const method = (init.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
  return { url, method, headers: new Headers(init.headers) };
}

export function createMemoryR2(options: MemoryR2Options = {}) {
  const buckets = new Map<string, Map<string, StoredObject>>();
  const calls: string[] = [];
  const faults = {
    /** Chaves cujo GET devolve bytes trocados. */
    corruptGet: new Set<string>(),
    /** Chaves cujo GET devolve um byte a menos. */
    shortGet: new Set<string>(),
    /** O PUT descarta o `Cache-Control`. */
    dropCacheControlOnPut: false,
    /** A lista omite `is_truncated` mesmo cortada. */
    hideTruncation: false,
    /** Chamado depois de cada List Objects, com o número da chamada (para mudar a origem no meio). */
    afterList: null as null | ((listCall: number) => void),
    /** A URL pública não manda CORS. */
    noCors: false,
    /** A lista vem sem `last_modified`. */
    omitLastModified: false,
    /** A lista vem sem `http_metadata` (como se a API não o devolvesse). */
    omitHttpMetadata: false,
    /** Chaves cujo Get Object manda um `Cache-Control` diferente do da lista. */
    wrongGetCacheControl: new Set<string>(),
    /**
     * Quantas vezes a conexão cai em cada chamada, pelo texto de `calls` (ex.:
     * `GET origem/gabi-archive-media/archive/a.jpg`): o `fetch` rejeita com `TypeError('terminated')`,
     * como o undici fez no ensaio da #683 (#828).
     */
    dropConnection: new Map<string, number>(),
    /** Quantas vezes o corpo de cada chamada (mesmo formato) é cortado no meio, depois de alguns bytes. */
    dropBody: new Map<string, number>(),
    /** Quantas vezes cada chamada (mesmo formato) responde 503 antes de responder de verdade. */
    serverError: new Map<string, number>(),
  };

  /** O mesmo status e cabeçalhos, mas o corpo cai com `terminated` depois do primeiro byte. */
  async function cutBody(response: Response): Promise<Response> {
    const bytes = new Uint8Array(await response.arrayBuffer());
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes.slice(0, 1));
        controller.error(new TypeError('terminated'));
      },
    });
    return new Response(stream, { status: response.status, headers: response.headers });
  }

  /** Gasta uma das falhas programadas para a chamada; `true` se ainda havia uma. */
  function takeFault(counts: Map<string, number>, call: string): boolean {
    const left = counts.get(call) ?? 0;
    if (left <= 0) {
      return false;
    }
    counts.set(call, left - 1);
    return true;
  }
  let listCalls = 0;

  function bucketOf(account: string, name: string): Map<string, StoredObject> {
    const id = `${account}/${name}`;
    let bucket = buckets.get(id);
    if (!bucket) {
      bucket = new Map();
      buckets.set(id, bucket);
    }
    return bucket;
  }

  function put(
    account: string,
    name: string,
    key: string,
    bytes: Uint8Array,
    httpMetadata: Record<string, string> = {},
    extra: {
      customMetadata?: Record<string, string>;
      storageClass?: string;
      lastModified?: string;
    } = {}
  ): void {
    bucketOf(account, name).set(key, {
      bytes: new Uint8Array(bytes),
      httpMetadata: { ...httpMetadata },
      customMetadata: { ...(extra.customMetadata ?? {}) },
      storageClass: extra.storageClass ?? 'Standard',
      lastModified: extra.lastModified ?? new Date().toISOString(),
    });
  }

  function list(account: string, name: string, params: URLSearchParams): Response {
    const perPage = Math.min(1000, Math.max(1, Number(params.get('per_page') ?? 20)));
    // O cursor é opaco e diferente do `start_after`: a posição na lista, não a última chave.
    const cursor = params.get('cursor');
    const after = params.get('start_after');
    const objects = bucketOf(account, name);
    const sorted = [...objects.keys()].sort(compareKeys);
    const offset = cursor
      ? Number(JSON.parse(Buffer.from(cursor, 'base64url').toString()).offset)
      : sorted.filter((key) => after !== null && compareKeys(key, after) <= 0).length;
    const keys = sorted.slice(offset);
    const pageKeys = keys.slice(0, perPage);
    const truncated = keys.length > perPage;
    const result = pageKeys.map((key) => {
      const object = objects.get(key) as StoredObject;
      return {
        key,
        size: object.bytes.byteLength,
        etag: md5(object.bytes),
        ...(faults.omitLastModified ? {} : { last_modified: object.lastModified }),
        ...(faults.omitHttpMetadata ? {} : { http_metadata: object.httpMetadata }),
        custom_metadata: object.customMetadata,
        storage_class: object.storageClass,
        ssec: false,
      };
    });
    const resultInfo: Record<string, unknown> = { per_page: perPage };
    if (truncated) {
      resultInfo.cursor = Buffer.from(JSON.stringify({ offset: offset + perPage })).toString(
        'base64url'
      );
    }
    if (!truncated || !faults.hideTruncation) {
      resultInfo.is_truncated = truncated;
    }
    listCalls += 1;
    faults.afterList?.(listCalls);
    return json({ success: true, errors: [], messages: [], result, result_info: resultInfo });
  }

  function servePublic(url: URL, method: string, headers: Headers): Response {
    const [account, name] = (options.publicBucket ?? '/').split('/');
    const key = decodeKey(url.pathname.slice(1));
    calls.push(`public ${method} ${key}`);
    const object = bucketOf(account, name).get(key);
    if (!object) {
      return new Response(null, { status: 404 });
    }
    const out = new Headers({ 'content-length': String(object.bytes.byteLength) });
    for (const [field, header] of [
      ['contentType', 'content-type'],
      ['cacheControl', 'cache-control'],
    ]) {
      const value = object.httpMetadata[field];
      if (value) {
        out.set(header, value);
      }
    }
    if (!faults.noCors && headers.get('origin')) {
      out.set('access-control-allow-origin', '*');
    }
    return new Response(method === 'HEAD' ? null : new Uint8Array(object.bytes), {
      status: 200,
      headers: out,
    });
  }

  function getObject(objects: Map<string, StoredObject>, key: string): Response {
    const object = objects.get(key);
    if (!object) {
      return failure(404, 'not found');
    }
    let bytes = new Uint8Array(object.bytes);
    if (faults.corruptGet.has(key)) {
      bytes[0] ^= 0xff;
    }
    if (faults.shortGet.has(key)) {
      bytes = bytes.slice(0, -1);
    }
    const headers = new Headers();
    if (object.httpMetadata.contentType) {
      headers.set('content-type', object.httpMetadata.contentType);
    }
    // Sem `cacheControl` gravado, a API real devolveu `no-store` no ensaio da #683.
    const cacheControl = faults.wrongGetCacheControl.has(key)
      ? 'no-store'
      : (object.httpMetadata.cacheControl ?? 'no-store');
    headers.set('cache-control', cacheControl);
    return new Response(bytes, { status: 200, headers });
  }

  async function putFromRequest(
    target: { account: string; name: string; key: string },
    headers: Headers,
    body: BodyInit | null | undefined
  ): Promise<Response> {
    const bytes = new Uint8Array(await new Response(body).arrayBuffer());
    const httpMetadata: Record<string, string> = {};
    const contentType = headers.get('content-type');
    // O `cf-r2-cache-control` passa sem erro e sem efeito, como no ensaio da #683; o
    // `Cache-Control` padrão vira metadado, como o `wrangler r2 object put` supõe (#829).
    const cacheControl = headers.get('cache-control');
    if (contentType) {
      httpMetadata.contentType = contentType;
    }
    if (cacheControl && !faults.dropCacheControlOnPut) {
      httpMetadata.cacheControl = cacheControl;
    }
    put(target.account, target.name, target.key, bytes, httpMetadata);
    return json({ success: true, errors: [], messages: [], result: {} });
  }

  /** GET, PUT ou DELETE de um objeto. */
  function serveObject(
    target: { account: string; name: string; key: string },
    method: string,
    headers: Headers,
    body: BodyInit | null | undefined
  ): Promise<Response> | Response {
    const objects = bucketOf(target.account, target.name);
    if (method === 'GET') {
      return getObject(objects, target.key);
    }
    if (method === 'PUT') {
      return putFromRequest(target, headers, body);
    }
    if (method === 'DELETE') {
      objects.delete(target.key);
      return json({ success: true, errors: [], messages: [], result: {} });
    }
    return failure(405, method);
  }

  /** A falha programada para a chamada, se houver: a conexão cai (rejeita) ou um 503. */
  function injectedFault(call: string): Response | null {
    if (takeFault(faults.dropConnection, call)) {
      throw new TypeError('terminated');
    }
    return takeFault(faults.serverError, call) ? failure(503, 'server') : null;
  }

  async function serveApi(
    match: RegExpExecArray,
    request: ReturnType<typeof requestOf>,
    body: BodyInit | null | undefined
  ): Promise<Response> {
    const [, account, name, rawKey] = match;
    const key = rawKey === undefined ? null : decodeKey(rawKey);
    const { method, headers, url } = request;
    const call = `${method} ${account}/${name}${key === null ? '' : `/${key}`}`;
    calls.push(call);
    const injected = injectedFault(call);
    if (injected) {
      return injected;
    }
    if (options.requireAuth && headers.get('authorization') !== `Bearer token-${account}`) {
      return failure(403, 'auth');
    }
    if (key === null) {
      return method === 'GET' ? list(account, name, url.searchParams) : failure(405, method);
    }
    return withBodyFault(call, await serveObject({ account, name, key }, method, headers, body));
  }

  /** Corta o corpo quando há um `dropBody` programado para a chamada. */
  function withBodyFault(call: string, response: Response): Response | Promise<Response> {
    return takeFault(faults.dropBody, call) ? cutBody(response) : response;
  }

  async function fetchImpl(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
    const request = requestOf(input, init);
    if (options.publicHost && request.url.host === options.publicHost) {
      return servePublic(request.url, request.method, request.headers);
    }
    const match = request.url.host === 'api.cloudflare.com' ? API.exec(request.url.pathname) : null;
    if (!match) {
      throw new Error(`memory-r2: URL inesperada ${request.url.href}`);
    }
    return serveApi(match, request, init.body);
  }

  return { fetch: fetchImpl, put, buckets: bucketOf, calls, faults };
}
