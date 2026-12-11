import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { TINY_PNG } from './fixtures/tiny-png';

/**
 * Invariante 3 da #182 (#234): nenhum CLI do catálogo grava nem apaga no
 * bucket remoto sem uma flag explícita (`--push`). Cada CLI roda de verdade,
 * com os dois transportes de `scripts/lib/r2.ts` trocados por falsos que só
 * registram a chamada: o Wrangler por um `npx` falso no `PATH` e a API REST da
 * Cloudflare por um `fetch` pré-carregado (`fixtures/fake-r2-fetch.mjs`).
 *
 * Fora daqui ficam os CLIs que só leem o bucket: `db:check` (`--remote` faz
 * HEAD na URL pública) e `db:pull` (traz o R2 para a cópia local do R2).
 * Que o fixture nunca vai ao R2 é o `fixture-never-pushed.test.ts` (#476).
 */
const PACKAGE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FIXTURE_DB = path.join(PACKAGE_DIR, 'db');
const FAKE_FETCH = path.join(PACKAGE_DIR, 'tests', 'fixtures', 'fake-r2-fetch.mjs');
const BUCKET = 'bucket-de-teste';

/** Cada caso faz `spawn` do CLI (e o ingest codifica imagens): mesmo teto do #113. */
const CLI_TIMEOUT = 30_000;

let server: Server;
let baseUrl = '';
let mediaUrl = '';
let work = '';
let fakeBin = '';
let log = '';
let mirror = '';
/** A cópia do R2 que `db:push` e `db:reindex -- --push` leem (#476). */
let copy = '';
let projetos = '';
/** O "original" que o servidor devolve para toda mídia (o `db:copies` gera cópias dele). */
let original: Buffer;
/** Um backup da cópia do bucket (#681), com um objeto, para o `db:bucket-copy copy`. */
let bucketBackup = '';
/** A chave de uma cópia menor (#696): o "R2" ainda não tem nenhuma. */
const COPY_KEY = /-\d+w-[a-z0-9]+\.webp$/;

beforeAll(async () => {
  // "R2" público local: o mirror do git, que ainda tem campos só em PT (o
  // `db:migrate-locales` tem o que migrar).
  original = await sharp({
    create: { width: 700, height: 500, channels: 3, background: { r: 90, g: 30, b: 160 } },
  })
    .jpeg()
    .toBuffer();
  server = createServer((req, res) => {
    const pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
    if (!pathname.startsWith('/catalogs/')) {
      // Mídia (o `db:copies` lê os originais e faz HEAD nas cópias): toda imagem é o mesmo
      // original, e nenhuma cópia existe ainda.
      const found = !COPY_KEY.test(pathname);
      res.writeHead(found ? 200 : 404);
      res.end(found && req.method !== 'HEAD' ? original : undefined);
      return;
    }
    const rel = pathname.replace(/^\/catalogs\//, '');
    const file = path.join(FIXTURE_DB, path.normalize(rel));
    const found = file.startsWith(FIXTURE_DB + path.sep) && existsSync(file);
    res.writeHead(found ? 200 : 404, { 'content-type': 'application/json' });
    res.end(found ? readFileSync(file) : '{}');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  mediaUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  baseUrl = `${mediaUrl}/catalogs`;

  work = mkdtempSync(path.join(tmpdir(), 'gabi-remote-flag-'));
  fakeBin = path.join(work, 'bin');
  mkdirSync(fakeBin);
  const npx = path.join(fakeBin, 'npx');
  writeFileSync(npx, '#!/bin/sh\necho "wrangler-cli $*" >> "$FAKE_R2_LOG"\n');
  chmodSync(npx, 0o755);
  log = path.join(work, 'r2-calls.log');
  projetos = path.join(work, 'projetos');
  mkdirSync(path.join(projetos, 'Langart'), { recursive: true });
  writeFileSync(path.join(projetos, 'Langart', 'capa.png'), TINY_PNG);

  bucketBackup = path.join(work, 'bucket-backup');
  mkdirSync(path.join(bucketBackup, 'objects', 'archive'), { recursive: true });
  writeFileSync(path.join(bucketBackup, 'objects', 'archive', 'peca.png'), TINY_PNG);
  const digest = (algorithm: string) => createHash(algorithm).update(TINY_PNG).digest('hex');
  writeFileSync(
    path.join(bucketBackup, 'manifest.json'),
    JSON.stringify({
      version: 1,
      complete: true,
      source: { accountId: 'conta-de-origem', bucket: 'bucket-de-origem' },
      startedAt: '2026-12-11T00:00:00Z',
      finishedAt: '2026-12-11T00:00:01Z',
      objectCount: 1,
      totalBytes: TINY_PNG.byteLength,
      objects: [
        {
          key: 'archive/peca.png',
          size: TINY_PNG.byteLength,
          etag: digest('md5'),
          md5: digest('md5'),
          sha256: digest('sha256'),
          httpMetadata: { contentType: 'image/png', cacheControl: 'public, max-age=60' },
          customMetadata: {},
          storageClass: 'Standard',
          lastModified: null,
        },
      ],
    })
  );
});

beforeEach(() => {
  rmSync(log, { force: true });
  // Mirror novo a cada caso: push, reindex e ingest reescrevem o db.json dele.
  mirror = path.join(work, 'db');
  rmSync(mirror, { recursive: true, force: true });
  cpSync(FIXTURE_DB, mirror, { recursive: true });
  // Como o `db:pull` a deixa, com um case diferente do fixture (o push recusa o que é igual).
  copy = path.join(work, 'r2-copy');
  rmSync(copy, { recursive: true, force: true });
  cpSync(FIXTURE_DB, copy, { recursive: true });
  const caseFile = path.join(copy, 'showcase', 'langart.json');
  const langart = JSON.parse(readFileSync(caseFile, 'utf8'));
  writeFileSync(caseFile, JSON.stringify({ ...langart, description: 'Texto do R2.' }));
  writeFileSync(
    path.join(copy, '.r2-copy.json'),
    JSON.stringify({
      source: 'https://r2.exemplo.test/catalogs',
      pulledAt: new Date().toISOString(),
      complete: true,
    })
  );
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  rmSync(work, { recursive: true, force: true });
});

type Transport = 'wrangler' | 'rest';

function run(
  script: string,
  args: string[],
  transport: Transport,
  extraEnv: Record<string, string> = {}
): Promise<{ status: number | null; out: string; calls: string[] }> {
  const childEnv: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    // Nenhuma credencial nem conta de verdade chega ao CLI (`CF_*` são os nomes
    // antigos do Wrangler).
    // `R2_*` cobre o `R2_BUCKET_NAME` e os `R2_SRC_*`/`R2_DST_*` da cópia do bucket (#681).
    const credential = /^(CLOUDFLARE_|CF_|R2_)/.test(key) || key === 'GABI_R2_COPY_DIR';
    if (value !== undefined && !credential) {
      childEnv[key] = value;
    }
  }
  Object.assign(childEnv, {
    // Sem o login do Wrangler da máquina, caso o `npx` falso não fosse o usado.
    HOME: work,
    XDG_CONFIG_HOME: path.join(work, 'config'),
    PATH: `${fakeBin}${path.delimiter}${process.env.PATH ?? ''}`,
    FAKE_R2_LOG: log,
    PUBLIC_MEDIA_MANIFEST_BASE: baseUrl,
    PUBLIC_MEDIA_BASE_URL: mediaUrl,
    GABI_DB_DIR: mirror,
    GABI_R2_COPY_DIR: copy,
    R2_BUCKET_NAME: BUCKET,
    CLOUDFLARE_ACCOUNT_ID: 'conta-de-teste',
    ...(transport === 'rest' ? { CLOUDFLARE_API_TOKEN: 'token-de-teste' } : {}),
    ...extraEnv,
  });

  return new Promise((resolve) => {
    const child = spawn(
      process.execPath,
      ['--experimental-strip-types', '--import', FAKE_FETCH, `scripts/${script}`, ...args],
      { cwd: PACKAGE_DIR, env: childEnv }
    );
    let out = '';
    child.stdout.on('data', (chunk) => {
      out += chunk;
    });
    child.stderr.on('data', (chunk) => {
      out += chunk;
    });
    child.on('close', (status) => {
      const calls = existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : [];
      resolve({ status, out, calls: calls.filter(Boolean) });
    });
  });
}

/** CLIs que gravam ou apagam no bucket remoto, com os argumentos de cada um. */
const WRITERS: {
  name: string;
  script: string;
  args: () => string[];
  deletes?: boolean;
  /** Só a API REST: a cópia do bucket não tem caminho pelo Wrangler. */
  restOnly?: boolean;
  env?: Record<string, string>;
}[] = [
  { name: 'db:push', script: 'push.ts', args: () => ['--only=showcase/langart.json'] },
  { name: 'db:reindex', script: 'reindex.ts', args: () => [] },
  { name: 'db:migrate-locales', script: 'migrate-locales.ts', args: () => [] },
  // #698: a confirmação de produção não basta; sem `--push`, nada é gravado.
  { name: 'db:copies', script: 'copies.ts', args: () => ['--696-em-producao'] },
  {
    name: 'db:ingest',
    script: 'ingest.ts',
    // O replace tira do ar os Cases sem pasta em `projetos/`, e a mídia deles
    // fica órfã: com `--prune`, o ingest a apaga. Sem `--push`, nem isso.
    args: () => ['--only=projetos', `--projetos=${projetos}`, '--allow-remove', '--prune'],
    deletes: true,
  },
  {
    // #681: grava no destino, com um token próprio, e nunca apaga.
    name: 'db:bucket-copy',
    script: 'bucket-copy.ts',
    // O `--to` só vale com `--push`; sem ele, nada muda na simulação.
    args: () => ['copy', `--from=${bucketBackup}`, `--to=conta-de-teste/${BUCKET}`],
    restOnly: true,
    env: {
      R2_DST_ACCOUNT_ID: 'conta-de-teste',
      R2_DST_BUCKET: BUCKET,
      R2_DST_TOKEN: 'token-de-teste',
    },
  },
];

describe('db:bucket-copy: guardas da CLI (#681)', { timeout: CLI_TIMEOUT }, () => {
  const dst = {
    R2_DST_ACCOUNT_ID: 'conta-de-teste',
    R2_DST_BUCKET: BUCKET,
    R2_DST_TOKEN: 'token-de-teste',
  };
  const src = { R2_SRC_ACCOUNT_ID: 'origem', R2_SRC_BUCKET: BUCKET, R2_SRC_TOKEN: 'token-src' };

  it.each([
    ['without --to', []],
    ['with a --to that is not the destination', [`--to=outra-conta/${BUCKET}`]],
  ])('refuses --push %s, before any call', async (_case, extra) => {
    const { status, out, calls } = await run(
      'bucket-copy.ts',
      ['copy', `--from=${bucketBackup}`, '--push', ...extra],
      'rest',
      dst
    );
    expect(status, out).toBe(1);
    expect(out).toMatch(/confirme o destino/);
    expect(calls, out).toEqual([]);
  });

  it('refuses a backup folder inside the repository, also through a symlink', async () => {
    const inside = path.join(PACKAGE_DIR, 'tests', 'nao-criar-backup');
    const link = path.join(work, 'link-para-o-pacote');
    symlinkSync(PACKAGE_DIR, link);
    for (const out of [inside, path.join(link, 'nao-criar-backup')]) {
      const result = await run('bucket-copy.ts', ['backup', `--out=${out}`], 'rest', src);
      expect(result.status, result.out).toBe(1);
      expect(result.out).toMatch(/backup dentro do repositório/);
      expect(result.calls).toEqual([]);
      expect(existsSync(inside)).toBe(false);
    }
  });
});

describe.each(['wrangler', 'rest'] as const)('transporte %s', (transport) => {
  const writers = WRITERS.filter((writer) => transport === 'rest' || !writer.restOnly);
  describe.each(writers)('$name', { timeout: CLI_TIMEOUT }, ({ script, args, deletes, env }) => {
    it('does not touch the remote bucket without --push', async () => {
      const { status, out, calls } = await run(script, args(), transport, env);
      expect(status, out).toBe(0);
      expect(calls, out).toEqual([]);
    });

    it('writes to the remote bucket with --push', async () => {
      const { status, out, calls } = await run(script, [...args(), '--push'], transport, env);
      expect(status, out).toBe(0);
      expect(calls.length, out).toBeGreaterThan(0);
      expect(
        calls.every((call) => call.includes(BUCKET)),
        calls.join('\n')
      ).toBe(true);
      // Quem não apaga (a cópia do bucket, #681, entre eles) não chama nenhum DELETE.
      if (!deletes) {
        expect(
          calls.some((call) => / object delete |^rest DELETE /.test(call)),
          calls.join('\n')
        ).toBe(false);
      }
      if (deletes) {
        // Wrangler: `… r2 object delete …`; REST: `rest DELETE …`.
        expect(
          calls.some((call) => / object delete |^rest DELETE /.test(call)),
          calls.join('\n')
        ).toBe(true);
      }
    });
  });
});
