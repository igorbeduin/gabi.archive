import { spawn } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/**
 * #171 — a playlist chega à cópia do R2 pelo `db:pull` e entra no `db.json` do ingest offline,
 * como já fazia o caminho com rede. Sem rede: um "R2" HTTP local e mirrors temporários. O `db:pull`
 * grava na cópia do R2 (`GABI_R2_COPY_DIR`), nunca no fixture (#476).
 */
const PACKAGE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FIXTURE_DB = path.join(PACKAGE_DIR, 'db');
const CLI_TIMEOUT = 30_000;
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64'
);
const MUSIC = {
  version: 1,
  catalog: 'music',
  order: ['happy-lullaby'],
  items: {
    'happy-lullaby': {
      id: 'happy-lullaby',
      key: 'music/happy-lullaby-abc.mp3',
      title: 'Happy Lullaby',
      duration: 39.6,
      ext: 'mp3',
    },
  },
};

let server: Server;
let baseUrl = '';
let work = '';
/** O que o "R2" serve; cada teste pode tirar a playlist. */
const docs = new Map<string, unknown>();

beforeAll(async () => {
  for (const rel of [
    'db.json',
    'site.json',
    'archive.manifest.json',
    'branding.manifest.json',
    'trabalhos.manifest.json',
    'colagens.manifest.json',
  ]) {
    docs.set(rel, JSON.parse(readFileSync(path.join(FIXTURE_DB, rel), 'utf8')));
  }
  server = createServer((req, res) => {
    const rel = decodeURIComponent((req.url ?? '').replace(/^\/catalogs\//, ''));
    const doc = docs.get(rel);
    res.writeHead(doc ? 200 : 404, { 'content-type': 'application/json' });
    res.end(doc ? JSON.stringify(doc) : '{}');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/catalogs`;
  work = mkdtempSync(path.join(tmpdir(), 'gabi-mirror-music-'));
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  rmSync(work, { recursive: true, force: true });
});

function freshMirror(name: string): string {
  const dir = path.join(work, name);
  cpSync(FIXTURE_DB, dir, { recursive: true });
  return dir;
}

function run(script: string, args: string[], mirror: string, copy?: string) {
  return new Promise<{ status: number | null; out: string }>((resolve) => {
    const child = spawn(process.execPath, ['--experimental-strip-types', script, ...args], {
      cwd: PACKAGE_DIR,
      env: {
        ...process.env,
        PUBLIC_MEDIA_MANIFEST_BASE: baseUrl,
        GABI_DB_DIR: mirror,
        // Sempre uma pasta do teste: nunca a `.r2-copy` de verdade do dono.
        GABI_R2_COPY_DIR: copy ?? path.join(work, 'sem-copia'),
      },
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

describe('a playlist no mirror (#171)', { timeout: CLI_TIMEOUT }, () => {
  it('db:pull traz o music.manifest.json quando o bucket tem', async () => {
    docs.set('music.manifest.json', MUSIC);
    const mirror = freshMirror('pull-com');
    const copy = path.join(work, 'copia-com');
    const { status, out } = await run('scripts/pull.ts', [], mirror, copy);
    expect(status, out).toBe(0);
    const pulled = JSON.parse(readFileSync(path.join(copy, 'music.manifest.json'), 'utf8'));
    expect(pulled.order).toEqual(['happy-lullaby']);
    // O índice e os 6 documentos servidos (as vitrines não estão no "R2" de teste).
    expect(out).toContain('Cópia do R2 sincronizada: 7 documentos.');
    expect(existsSync(path.join(mirror, 'music.manifest.json'))).toBe(false);
  });

  it('db:pull sem playlist no bucket só avisa', async () => {
    docs.delete('music.manifest.json');
    const mirror = freshMirror('pull-sem');
    const copy = path.join(work, 'copia-sem');
    const { status, out } = await run('scripts/pull.ts', [], mirror, copy);
    expect(status, out).toBe(0);
    expect(out).toContain('ausente no bucket: music.manifest.json');
    expect(existsSync(path.join(copy, 'music.manifest.json'))).toBe(false);
    // A playlist ausente não entra na contagem.
    expect(out).toContain('Cópia do R2 sincronizada: 6 documentos.');
  });

  it('o ingest offline gera catalogs.music a partir da playlist do mirror', async () => {
    const mirror = freshMirror('ingest-offline');
    writeFileSync(path.join(mirror, 'music.manifest.json'), JSON.stringify(MUSIC));
    const archive = path.join(work, 'archive-offline');
    mkdirSync(archive, { recursive: true });
    writeFileSync(path.join(archive, 'flor.png'), TINY_PNG);
    const { status, out } = await run(
      'scripts/ingest.ts',
      ['--offline', '--only=archive', `--archive=${archive}`, '--mode=merge'],
      mirror
    );
    expect(status, out).toBe(0);
    const index = JSON.parse(readFileSync(path.join(mirror, 'db.json'), 'utf8'));
    expect(index.catalogs.music).toMatchObject({ path: 'music.manifest.json', count: 1 });
  });
});
