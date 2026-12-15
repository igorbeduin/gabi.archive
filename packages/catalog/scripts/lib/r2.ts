import { spawn } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { CLOUDFLARE_ACCOUNT_ID } from '../../src/cloudflare-account.ts';

/**
 * Minimal R2 writer for the ingest CLIs.
 *
 * `CLOUDFLARE_API_TOKEN` (with R2 write scope) takes the fast REST path.
 * Without it we shell out to Wrangler, which can use an OAuth login but is
 * one process per object.
 */

export const MEDIA_CACHE_CONTROL = 'public, max-age=31536000, immutable';
export const DOCUMENT_CACHE_CONTROL = 'public, max-age=60';

/** O bucket de produção, quando nem `--bucket` nem `R2_BUCKET_NAME` dizem outro. */
export const DEFAULT_BUCKET = 'gabi-archive-media';

export type R2Target = {
  bucket: string;
  accountId: string;
  token: string | null;
};

export function resolveTarget(bucketArg?: string): R2Target {
  const bucket = bucketArg || process.env.R2_BUCKET_NAME || DEFAULT_BUCKET;
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID || CLOUDFLARE_ACCOUNT_ID;
  const token = process.env.CLOUDFLARE_API_TOKEN?.trim() || null;
  return { bucket, accountId, token };
}

export function describeTransport(target: R2Target): string {
  return target.token ? 'Cloudflare REST API' : 'Wrangler CLI';
}

/**
 * `fetch` wants a `BodyInit`, and since TypeScript 5.7 a `Uint8Array` backed by
 * `ArrayBufferLike` no longer satisfies `BufferSource`. Copying into a plain
 * `ArrayBuffer` is the cheapest way to stay honest about the types.
 */
export function toArrayBuffer(view: Uint8Array): ArrayBuffer {
  return view.buffer.slice(view.byteOffset, view.byteOffset + view.byteLength) as ArrayBuffer;
}

function objectUrl(target: R2Target, key: string): string {
  const encoded = key.split('/').map(encodeURIComponent).join('/');
  return `https://api.cloudflare.com/client/v4/accounts/${target.accountId}/r2/buckets/${target.bucket}/objects/${encoded}`;
}

/**
 * Ambiente do `wrangler`: o do processo, com a conta do alvo fixada (#884). Com o login em mais de
 * uma conta e sem `CLOUDFLARE_ACCOUNT_ID`, o wrangler recusa em modo não interativo; o alvo já sabe
 * a conta (a do ambiente ou a do módulo), e é ela que vai junto.
 */
export function wranglerEnv(target: R2Target): NodeJS.ProcessEnv {
  return { ...process.env, CLOUDFLARE_ACCOUNT_ID: target.accountId };
}

function run(command: string, args: string[], env: NodeJS.ProcessEnv): Promise<void> {
  return new Promise((resolve, reject) => {
    const proc = spawn(command, args, { stdio: ['ignore', 'ignore', 'pipe'], shell: false, env });
    let stderr = '';
    proc.stderr.on('data', (chunk) => {
      stderr += String(chunk);
    });
    proc.on('error', reject);
    proc.on('close', (code) => {
      if (code === 0) {
        resolve();
        return;
      }
      reject(new Error(stderr.trim() || `${command} exited with ${code}`));
    });
  });
}

async function putViaRest(
  target: R2Target,
  key: string,
  body: Uint8Array,
  contentType: string,
  cacheControl: string
): Promise<void> {
  const res = await fetch(objectUrl(target, key), {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${target.token}`,
      'Content-Type': contentType,
      'Content-Length': String(body.byteLength),
      'Cache-Control': cacheControl,
    },
    body: toArrayBuffer(body),
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
  }
}

async function putViaWrangler(
  target: R2Target,
  key: string,
  body: Uint8Array,
  contentType: string,
  cacheControl: string
): Promise<void> {
  const dir = await mkdtemp(path.join(tmpdir(), 'gabi-r2-'));
  const file = path.join(dir, path.basename(key) || 'object');
  try {
    await writeFile(file, body);
    await run(
      'npx',
      [
        'wrangler',
        'r2',
        'object',
        'put',
        `${target.bucket}/${key}`,
        `--file=${file}`,
        `--content-type=${contentType}`,
        `--cache-control=${cacheControl}`,
        '--remote',
      ],
      wranglerEnv(target)
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export function putObject(
  target: R2Target,
  key: string,
  body: Uint8Array,
  contentType: string,
  cacheControl = MEDIA_CACHE_CONTROL
): Promise<void> {
  if (target.token) {
    return putViaRest(target, key, body, contentType, cacheControl);
  }
  return putViaWrangler(target, key, body, contentType, cacheControl);
}

export async function deleteObject(target: R2Target, key: string): Promise<void> {
  if (target.token) {
    const res = await fetch(objectUrl(target, key), {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${target.token}` },
    });
    if (!res.ok && res.status !== 404) {
      throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
    }
    return;
  }
  await run(
    'npx',
    ['wrangler', 'r2', 'object', 'delete', `${target.bucket}/${key}`, '--remote'],
    wranglerEnv(target)
  );
}

/** Runs `worker` over `items` with bounded concurrency, reporting progress. */
export async function runQueue<T>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<void>,
  onDone?: (completed: number, total: number, item: T) => void
): Promise<void> {
  let index = 0;
  let completed = 0;
  const total = items.length;

  async function loop(): Promise<void> {
    while (index < total) {
      const item = items[index++];
      await worker(item);
      completed += 1;
      onDone?.(completed, total, item);
    }
  }

  await Promise.all(
    Array.from({ length: Math.max(1, Math.min(concurrency, total)) }, () => loop())
  );
}
