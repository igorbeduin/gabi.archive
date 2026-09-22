export const R2_BINDING_MISSING_ERROR = 'Binding R2 ausente neste ambiente.';

export interface R2BucketLike {
  get(key: string): Promise<{ text(): Promise<string> } | null>;
  put(
    key: string,
    value: ReadableStream | ArrayBuffer | ArrayBufferView | string,
    options?: unknown
  ): Promise<unknown>;
  delete(key: string): Promise<void>;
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
