import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { isSafeDbDocumentPath, parseDatabaseIndex } from '../src/index';

/**
 * #201 — um `db.json` manipulado no bucket não faz o `db:pull` gravar fora da cópia do R2 (a
 * pasta onde ele grava desde a #476). Sem rede: um "R2" HTTP local e pastas temporárias, como em
 * `mirror-music.test.ts`.
 */
const PACKAGE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FIXTURE_DB = path.join(PACKAGE_DIR, 'db');
const CLI_TIMEOUT = 30_000;
const BAD_PATHS = [
  '../escape.json',
  '../../escape.json',
  'showcase/../../escape.json',
  '/tmp/escape.json',
  'C:\\escape.json',
  'showcase\\..\\escape.json',
  'https://x.example/escape.json',
  'archive.manifest.json/..',
  'site.txt',
  '',
];

let server: Server;
let baseUrl = '';
let work = '';
/** O que o "R2" serve. */
const docs = new Map<string, unknown>();
const fixture = (rel: string) => JSON.parse(readFileSync(path.join(FIXTURE_DB, rel), 'utf8'));

beforeAll(async () => {
  server = createServer((req, res) => {
    const rel = decodeURIComponent((req.url ?? '').replace(/^\/catalogs\//, ''));
    // O `fetch` normaliza `catalogs/../escape.json` para `/escape.json`: o atacante serve os dois.
    const escaped = rel === '../escape.json' || rel === '/escape.json';
    const doc = escaped ? docs.get('../escape.json') : docs.get(rel);
    res.writeHead(doc ? 200 : 404, { 'content-type': 'application/json' });
    res.end(doc ? JSON.stringify(doc) : '{}');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/catalogs`;
  work = mkdtempSync(path.join(tmpdir(), 'gabi-pull-traversal-'));
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  rmSync(work, { recursive: true, force: true });
});

function run(copy: string) {
  return new Promise<{ status: number | null; out: string }>((resolve) => {
    const child = spawn(process.execPath, ['--experimental-strip-types', 'scripts/pull.ts'], {
      cwd: PACKAGE_DIR,
      env: { ...process.env, PUBLIC_MEDIA_MANIFEST_BASE: baseUrl, GABI_R2_COPY_DIR: copy },
    });
    let out = '';
    child.stdout.on('data', (chunk) => {
      out += chunk;
    });
    child.stderr.on('data', (chunk) => {
      out += chunk;
    });
    child.on('close', (status) => resolve({ status, out }));
  });
}

describe('caminhos do índice (#201)', () => {
  it('isSafeDbDocumentPath aceita os caminhos do mirror e recusa os de fora', () => {
    const index = fixture('db.json');
    for (const ok of [
      index.config.path,
      ...Object.values(index.catalogs as Record<string, { path: string }>).map((c) => c.path),
      ...(index.projects as { path: string }[]).map((p) => p.path),
      'music.manifest.json',
    ]) {
      expect(isSafeDbDocumentPath(ok), ok).toBe(true);
    }
    for (const bad of BAD_PATHS) {
      expect(isSafeDbDocumentPath(bad), bad).toBe(false);
    }
  });

  it('o schema do índice recusa um caminho fora de catalogs/', () => {
    const index = fixture('db.json');
    expect(() => parseDatabaseIndex(index)).not.toThrow();
    expect(() => parseDatabaseIndex({ ...index, config: { path: '../escape.json' } })).toThrow(
      /caminho de documento inválido/
    );
    expect(() =>
      parseDatabaseIndex({
        ...index,
        projects: [{ ...index.projects[0], path: 'showcase/../../escape.json' }],
      })
    ).toThrow(/caminho de documento inválido/);
  });

  it(
    'db:pull com um db.json manipulado falha sem gravar nada, dentro nem fora da cópia',
    async () => {
      // Uma cópia de um pull anterior: a marca deixa o pull gravar nela.
      const copy = path.join(work, 'copia');
      cpSync(FIXTURE_DB, copy, { recursive: true });
      writeFileSync(path.join(copy, '.r2-copy.json'), JSON.stringify({ complete: true }));
      const before = readFileSync(path.join(copy, 'db.json'), 'utf8');
      const index = fixture('db.json');
      docs.clear();
      docs.set('db.json', {
        ...index,
        catalogs: { ...index.catalogs, archive: { path: '../escape.json' } },
      });
      docs.set('../escape.json', { pwned: true });
      const { status, out } = await run(copy);
      expect(status, out).not.toBe(0);
      expect(out).toMatch(/caminho de documento inválido/);
      expect(existsSync(path.join(work, 'escape.json'))).toBe(false);
      expect(readFileSync(path.join(copy, 'db.json'), 'utf8')).toBe(before);
    },
    CLI_TIMEOUT
  );

  it('mirrorPath recusa um caminho fora do mirror (segunda camada)', async () => {
    vi.stubEnv('GABI_DB_DIR', path.join(work, 'mirror-lib'));
    const { mirrorPath } = await import('../scripts/lib/mirror.ts');
    expect(mirrorPath('showcase/a.json')).toBe(path.join(work, 'mirror-lib', 'showcase', 'a.json'));
    for (const bad of ['../escape.json', '/tmp/escape.json', 'showcase/../../escape.json', '.']) {
      expect(() => mirrorPath(bad), bad).toThrow(/caminho fora do mirror/);
    }
  });
});
