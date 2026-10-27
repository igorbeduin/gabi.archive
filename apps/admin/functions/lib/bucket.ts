export const R2_BINDING_MISSING_ERROR = 'Binding R2 ausente neste ambiente.';

export interface R2ObjectBodyLike {
  /** Etag do objeto; o put com `onlyIf.etagMatches` usa (#93). */
  etag?: string;
  json<T = unknown>(): Promise<T>;
  text(): Promise<string>;
}

export interface R2ListedObject {
  key: string;
  uploaded?: string | Date;
}

export interface R2ListResultLike {
  objects: R2ListedObject[];
  truncated?: boolean;
  cursor?: string;
}

export interface R2BucketLike {
  put(
    key: string,
    value: ReadableStream | ArrayBuffer | ArrayBufferView | string,
    options?: unknown
  ): Promise<unknown>;
  get(key: string): Promise<R2ObjectBodyLike | null>;
  list(options?: { prefix?: string; cursor?: string; limit?: number }): Promise<R2ListResultLike>;
  /** O binding R2 aceita até 1000 chaves numa chamada. */
  delete(key: string | string[]): Promise<void>;
}

export interface Env {
  REQUIRE_CF_ACCESS?: string;
  R2_BUCKET?: R2BucketLike;
  MEDIA_BUCKET?: R2BucketLike;
  BUCKET?: R2BucketLike;
}

export function getBucket(env: Env): R2BucketLike | null {
  return env.R2_BUCKET || env.MEDIA_BUCKET || env.BUCKET || null;
}

export function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
}

export function errorMessage(err: unknown): string {
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return 'Erro inesperado';
}

export const DOCUMENT_METADATA = {
  httpMetadata: {
    contentType: 'application/json; charset=utf-8',
    cacheControl: 'public, max-age=60',
  },
} as const;

/** Writes one database document (`catalogs/…`) with the shared cache policy. */
export function putDocument(bucket: R2BucketLike, key: string, data: unknown): Promise<unknown> {
  return bucket.put(key, JSON.stringify(data, null, 2), DOCUMENT_METADATA);
}
