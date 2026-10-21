import { spawn } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/**
 * #46 — roda o `db:ingest` de verdade contra um "R2" HTTP local: o estado
 * anterior vem do bucket (não do mirror) e o replace que tiraria Cases do ar
 * só publica com --allow-remove.
 */
const PACKAGE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FIXTURE_DB = path.join(PACKAGE_DIR, 'db');
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64'
);

/** Documentos do "R2": a fixture + um case que só existe no bucket. */
function bucketDocuments(): Map<string, unknown> {
  const docs = new Map<string, unknown>();
  const read = (rel: string) => JSON.parse(readFileSync(path.join(FIXTURE_DB, rel), 'utf8'));
  for (const name of ['branding', 'trabalhos', 'archive', 'colagens']) {
    docs.set(`${name}.manifest.json`, read(`${name}.manifest.json`));
  }
  const trabalhos = docs.get('trabalhos.manifest.json') as {
    order: string[];
    items: Record<string, unknown>;
  };
  trabalhos.order.push('so-no-r2');
  trabalhos.items['so-no-r2'] = {
    id: 'so-no-r2',
    slug: 'so-no-r2',
    title: 'Salvo pelo admin',
    category: 'trabalhos',
    hover: { key: 'hover/so-no-r2.jpg' },
  };
  docs.set('showcase/so-no-r2.json', {
    title: 'Salvo pelo admin',
    slug: 'so-no-r2',
    category: 'trabalhos',
    media: [],
  });
  return docs;
}

let server: Server;
let baseUrl = '';
let work = '';
let projetos = '';
let mirror = '';

beforeAll(async () => {
  const docs = bucketDocuments();
  server = createServer((req, res) => {
    const rel = decodeURIComponent((req.url ?? '').replace(/^\/catalogs\//, ''));
    const doc = docs.get(rel);
    res.writeHead(doc ? 200 : 404, { 'content-type': 'application/json' });
    res.end(doc ? JSON.stringify(doc) : '{}');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/catalogs`;

  work = mkdtempSync(path.join(tmpdir(), 'gabi-ingest-'));
  projetos = path.join(work, 'projetos');
  mkdirSync(path.join(projetos, 'Langart'), { recursive: true });
  writeFileSync(path.join(projetos, 'Langart', 'capa.png'), TINY_PNG);
  // Mirror local velho: não conhece "so-no-r2".
  mirror = path.join(work, 'db');
  cpSync(FIXTURE_DB, mirror, { recursive: true });
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  rmSync(work, { recursive: true, force: true });
});

function ingest(...extra: string[]): Promise<{ status: number | null; out: string }> {
  return new Promise((resolve) => {
    const child = spawn(
      process.execPath,
      [
        '--experimental-strip-types',
        'scripts/ingest.ts',
        '--only=projetos',
        `--projetos=${projetos}`,
        ...extra,
      ],
      {
        cwd: PACKAGE_DIR,
        env: { ...process.env, PUBLIC_MEDIA_MANIFEST_BASE: baseUrl, GABI_DB_DIR: mirror },
      }
    );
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

describe('db:ingest (#46)', () => {
  it('reads the previous state from R2, not from the mirror', async () => {
    const { status, out } = await ingest('--mode=merge', '--dry-run');
    expect(status).toBe(0);
    expect(out).toContain(`estado anterior: R2 (${baseUrl})`);
    // Merge mantém o que o R2 lista, inclusive o case que o mirror não conhece.
    expect(out).toContain('projetos: 3 em branding, 4 em trabalhos');
  });

  it('lists the Cases a replace would take down', async () => {
    const { status, out } = await ingest('--dry-run');
    expect(status).toBe(0);
    expect(out).toContain(
      'Cases que saem das listagens (6): a-leste, catarine-camargo, djs-gostosas, fylhas-do-dragao, leticia-piercer, so-no-r2'
    );
  });

  it('refuses to push that replace without --allow-remove', async () => {
    const { status, out } = await ingest('--push', '--dry-run');
    expect(status).toBe(1);
    expect(out).toContain('--allow-remove');
  });

  it('refuses --offline with --push', async () => {
    const { status, out } = await ingest('--offline', '--push', '--dry-run');
    expect(status).toBe(1);
    expect(out).toContain('--offline');
  });
});
