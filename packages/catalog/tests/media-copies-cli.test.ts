import { spawn } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

/**
 * O CLI `db:copies` (#698) de ponta a ponta, sem rede e sem a conta: a URL pública do "R2" é um
 * servidor local sobre uma pasta temporária, e a API da Cloudflare é trocada por um falso com
 * estado (`fixtures/fake-r2-bucket.mjs`) que grava cada `PUT` nessa pasta. Prova a invariante 3
 * (nada é gravado sem `--push`), a guarda de produção (`--push` exige `--696-em-producao`) e que a
 * segunda execução não regrava. A lógica fina (colisão, retomada, concorrência) está em
 * `media-copies-backfill.test.ts`.
 */
const PACKAGE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FIXTURE_DB = path.join(PACKAGE_DIR, 'db');
const FAKE_BUCKET = path.join(PACKAGE_DIR, 'tests', 'fixtures', 'fake-r2-bucket.mjs');
const BUCKET = 'bucket-de-teste';
const CLI_TIMEOUT = 60_000;

let server: Server;
let origin = '';
let work = '';
let bucketDir = '';
let log = '';

/** Arquivos da pasta do "R2", relativos a ela, com o conteúdo. */
function snapshot(): Map<string, string> {
  const files = new Map<string, string>();
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(file);
      } else {
        files.set(path.relative(bucketDir, file), readFileSync(file).toString('base64'));
      }
    }
  };
  walk(bucketDir);
  return files;
}

beforeAll(async () => {
  work = mkdtempSync(path.join(tmpdir(), 'gabi-copies-cli-'));
  server = createServer((req, res) => {
    const rel = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname).replace(
      /^\/+/,
      ''
    );
    const file = path.join(bucketDir, path.normalize(rel));
    const found = file.startsWith(bucketDir + path.sep) && existsSync(file);
    res.writeHead(found ? 200 : 404);
    res.end(found && req.method !== 'HEAD' ? readFileSync(file) : undefined);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

beforeEach(async () => {
  bucketDir = path.join(work, 'r2');
  rmSync(bucketDir, { recursive: true, force: true });
  log = path.join(work, 'r2-calls.log');
  rmSync(log, { force: true });
  // O banco do "R2": o fixture como ponto de partida, com um Acervo e colagens só com peças daqui.
  cpSync(FIXTURE_DB, path.join(bucketDir, 'catalogs'), { recursive: true });
  writeFileSync(
    path.join(bucketDir, 'catalogs', 'archive.manifest.json'),
    JSON.stringify({
      version: 1,
      catalog: 'archive',
      order: ['flor'],
      items: {
        flor: {
          id: 'flor',
          key: 'archive/flor',
          title: 'Flor',
          date: '2026',
          width: 1000,
          height: 750,
          ext: 'jpg',
        },
      },
    })
  );
  writeFileSync(
    path.join(bucketDir, 'catalogs', 'colagens.manifest.json'),
    JSON.stringify({
      version: 1,
      catalog: 'colagens',
      order: ['ceu'],
      items: {
        ceu: { id: 'ceu', key: 'colagens/ceu', title: 'Céu', width: 500, height: 400, ext: 'png' },
      },
    })
  );
  mkdirSync(path.join(bucketDir, 'archive'));
  mkdirSync(path.join(bucketDir, 'colagens'));
  const image = (width: number, height: number) =>
    sharp({
      create: { width, height, channels: 4, background: { r: 10, g: 120, b: 60, alpha: 0.6 } },
    });
  writeFileSync(
    path.join(bucketDir, 'archive', 'flor.jpg'),
    await image(1000, 750).jpeg().toBuffer()
  );
  writeFileSync(
    path.join(bucketDir, 'colagens', 'ceu.png'),
    await image(500, 400).png().toBuffer()
  );
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  rmSync(work, { recursive: true, force: true });
});

/** `overrides` troca variáveis do ambiente do CLI; `undefined` tira a variável. */
function run(
  args: string[],
  overrides: Record<string, string | undefined> = {}
): Promise<{ status: number | null; out: string; calls: string[] }> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    // Nenhuma credencial nem conta de verdade chega ao CLI, nem uma URL do banco da máquina.
    const outside = /^(CLOUDFLARE_|CF_|PUBLIC_MEDIA_)/.test(key) || key === 'R2_BUCKET_NAME';
    if (value !== undefined && !outside) {
      env[key] = value;
    }
  }
  Object.assign(env, {
    HOME: work,
    XDG_CONFIG_HOME: path.join(work, 'config'),
    FAKE_R2_LOG: log,
    FAKE_R2_DIR: bucketDir,
    PUBLIC_MEDIA_BASE_URL: origin,
    PUBLIC_MEDIA_MANIFEST_BASE: `${origin}/catalogs`,
    R2_BUCKET_NAME: BUCKET,
    CLOUDFLARE_ACCOUNT_ID: 'conta-de-teste',
    CLOUDFLARE_API_TOKEN: 'token-de-teste',
  });
  for (const [key, value] of Object.entries(overrides)) {
    if (value === undefined) {
      delete env[key];
    } else {
      env[key] = value;
    }
  }
  return new Promise((resolve) => {
    const child = spawn(
      process.execPath,
      ['--experimental-strip-types', '--import', FAKE_BUCKET, 'scripts/copies.ts', ...args],
      { cwd: PACKAGE_DIR, env }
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

const archiveDoc = () =>
  JSON.parse(readFileSync(path.join(bucketDir, 'catalogs', 'archive.manifest.json'), 'utf8'));

describe('db:copies (CLI, #698)', { timeout: CLI_TIMEOUT }, () => {
  it('sem --push é simulação: não toca no bucket', async () => {
    const before = snapshot();
    const { status, out, calls } = await run([]);
    expect(status, out).toBe(0);
    expect(calls, out).toEqual([]);
    expect(snapshot()).toEqual(before);
    expect(out).toMatch(/Simulação: 2 peças, 5 cópias a gravar\. Nada foi gravado\./);
    expect(out).toMatch(/Bytes: /);
  });

  it('a guarda de produção recusa --push sem --696-em-producao, antes de ler ou gravar', async () => {
    const before = snapshot();
    const { status, out, calls } = await run(['--push']);
    expect(status, out).toBe(1);
    expect(out).toMatch(/--push só com --696-em-producao/);
    expect(calls).toEqual([]);
    expect(snapshot()).toEqual(before);
  });

  it('com --push --696-em-producao grava cópias e documento; a segunda execução não regrava', async () => {
    const first = await run(['--push', '--696-em-producao']);
    expect(first.status, first.out).toBe(0);
    const puts = first.calls.filter((call) => call.startsWith('rest PUT '));
    expect(puts.length, first.out).toBe(first.calls.length);
    expect(puts.every((call) => call.includes(`/r2/buckets/${BUCKET}/objects/`))).toBe(true);
    // 2 cópias da flor (480/720), 3 do céu (120/200/360) e os dois documentos.
    expect(puts.filter((call) => call.endsWith('.webp'))).toHaveLength(5);
    expect(puts.filter((call) => call.includes('/objects/catalogs/'))).toHaveLength(2);
    expect(archiveDoc().items.flor.copies.map((copy: { width: number }) => copy.width)).toEqual([
      480, 720,
    ]);

    rmSync(log, { force: true });
    const before = snapshot();
    const second = await run(['--push', '--696-em-producao']);
    expect(second.status, second.out).toBe(0);
    expect(second.calls, second.out).toEqual([]);
    expect(snapshot()).toEqual(before);
  });

  it('--push no bucket de produção recusa a URL do banco que não é a de produção (o mirror do git, por exemplo)', async () => {
    const before = snapshot();
    // Sem R2_BUCKET_NAME: o bucket resolvido é o de produção, e as URLs são as do servidor local.
    const { status, out, calls } = await run(['--push', '--696-em-producao'], {
      R2_BUCKET_NAME: undefined,
    });
    expect(status, out).toBe(1);
    expect(out).toMatch(/--push no bucket de produção \(gabi-archive-media\) só lendo dele/);
    expect(calls).toEqual([]);
    expect(snapshot()).toEqual(before);
  });

  it('--push em outro bucket (R2_BUCKET_NAME) recusa ler do banco de produção', async () => {
    const { status, out, calls } = await run(['--push', '--696-em-producao'], {
      PUBLIC_MEDIA_BASE_URL: undefined,
      PUBLIC_MEDIA_MANIFEST_BASE: undefined,
    });
    expect(status, out).toBe(1);
    expect(out).toMatch(/--push no bucket bucket-de-teste exige PUBLIC_MEDIA_MANIFEST_BASE/);
    expect(calls).toEqual([]);
  });

  it('falha no documento: o relatório sai mesmo assim, com código 1', async () => {
    // A API responde 500 a toda gravação de documento: as cópias sobem, os documentos não.
    const { status, out } = await run(['--push', '--696-em-producao'], {
      FAKE_R2_FAIL_DOCUMENTS: '1',
    });
    expect(status, out).toBe(1);
    expect(out).toMatch(/Falhas: 2\./);
    expect(out).toMatch(/archive\/\(documento archive\)/);
    expect(out).toMatch(/Maior original: 1000 px\./);
  });
});
