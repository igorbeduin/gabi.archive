import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { colagensFallbackKey, listColagensEntries, parseColagensManifest } from '../src/index';

const PACKAGE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FIXTURE_DB = path.join(PACKAGE_DIR, 'db');

/**
 * Cada teste faz `spawnSync` do `check.ts` (uma inicialização do Node), o que sob
 * carga passa dos 5 s padrão do Vitest (#113, #133).
 */
const CLI_TIMEOUT = 30_000;

const dirs: string[] = [];

function copyFixture(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'gabi-db-check-'));
  dirs.push(dir);
  cpSync(FIXTURE_DB, dir, { recursive: true });
  return dir;
}

function runCheck(dbDir: string) {
  return spawnSync(process.execPath, ['--experimental-strip-types', 'scripts/check.ts'], {
    cwd: PACKAGE_DIR,
    env: { ...process.env, GABI_DB_DIR: dbDir },
    encoding: 'utf8',
  });
}

afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('db:check (#61)', { timeout: CLI_TIMEOUT }, () => {
  it('passes on the fixture database', () => {
    const result = runCheck(copyFixture());
    expect(result.stderr).not.toContain('erro:');
    expect(result.status).toBe(0);
  });

  it('fails when a slug is listed in both Branding and Trabalhos', () => {
    const dir = copyFixture();
    const file = path.join(dir, 'trabalhos.manifest.json');
    const trabalhos = JSON.parse(readFileSync(file, 'utf8'));
    trabalhos.order.push('langart-copia');
    trabalhos.items['langart-copia'] = {
      id: 'langart-copia',
      slug: 'langart',
      title: 'Langart (cópia)',
      category: 'trabalhos',
      hover: { key: 'hover/langart.jpg' },
    };
    writeFileSync(file, JSON.stringify(trabalhos));

    const result = runCheck(dir);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('slug "langart" em branding e trabalhos');
  });

  it('confere só os derivados das Colagens que o site pede (#192)', () => {
    const count = (dir: string) =>
      Number(/(\d+) objetos de mídia/.exec(runCheck(dir).stdout)?.[1] ?? Number.NaN);
    const base = copyFixture();
    const before = count(base);
    const dir = copyFixture();
    const file = path.join(dir, 'colagens.manifest.json');
    const colagens = JSON.parse(readFileSync(file, 'utf8'));
    const first = colagens.order[0];
    // A primeira peça da fixture vem do ingest: chave sem extensão, com os dois derivados.
    expect(colagens.items[first].key).not.toMatch(/\.[a-z0-9]+$/i);
    expect(colagens.items[first].formats).toBeUndefined();
    // Sem derivados gravados, o site não pede <source>: o check não confere .avif nem .webp.
    colagens.items[first].formats = [];
    writeFileSync(file, JSON.stringify(colagens));
    expect(count(dir)).toBe(before - 2);
    // Só o WebP: confere um a mais que nenhum.
    colagens.items[first].formats = ['webp'];
    writeFileSync(file, JSON.stringify(colagens));
    expect(count(dir)).toBe(before - 1);
  });

  it('--remote acusa a cópia menor que falta no bucket, e só ela (#696)', async () => {
    const dir = copyFixture();
    const present: string[] = [];
    const missing: string[] = [];
    const addCopies = (name: 'archive' | 'colagens') => {
      const file = path.join(dir, `${name}.manifest.json`);
      const manifest = JSON.parse(readFileSync(file, 'utf8'));
      const item = manifest.items[manifest.order[0]];
      // No nome da imagem (`isCopyKeyOf`): `<key>-<largura>w-<versão>.webp`.
      const copiesOf = (stem: string) => {
        present.push(`${stem}-320w-mk1.webp`);
        missing.push(`${stem}-640w-mk1.webp`);
        return [
          { width: 320, key: `${stem}-320w-mk1.webp` },
          { width: 640, key: `${stem}-640w-mk1.webp` },
        ];
      };
      item.copies = copiesOf(item.key);
      if (name === 'archive') {
        item.images = [
          {
            key: 'archive/aux',
            width: 900,
            height: 600,
            formats: [],
            copies: copiesOf('archive/aux'),
          },
        ];
      }
      writeFileSync(file, JSON.stringify(manifest));
    };
    addCopies('archive');
    addCopies('colagens');

    // Um bucket público de mentira: tudo existe, menos as cópias de `missing`.
    const asked: string[] = [];
    const server = createServer((req, res) => {
      const key = (req.url ?? '').slice(1);
      asked.push(key);
      res.writeHead(missing.includes(key) ? 404 : 200).end();
    }).listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    try {
      const child = spawn(
        process.execPath,
        ['--experimental-strip-types', 'scripts/check.ts', '--remote'],
        {
          cwd: PACKAGE_DIR,
          env: { ...process.env, GABI_DB_DIR: dir, PUBLIC_MEDIA_BASE_URL: base },
        }
      );
      let stderr = '';
      child.stderr.on('data', (chunk) => {
        stderr += chunk;
      });
      const [status] = await once(child, 'close');
      expect(status).toBe(1);
      const reported = [...stderr.matchAll(/media inacessível: 404 (\S+)/g)].map((m) => m[1]);
      expect(reported.sort()).toEqual(missing.map((key) => `${base}/${key}`).sort());
      for (const key of present) {
        expect(asked).toContain(key);
      }
    } finally {
      server.close();
    }
  });

  it('--remote confere o vídeo do Acervo (#814) como o objeto da key, principal e auxiliar', async () => {
    const dir = copyFixture();
    const file = path.join(dir, 'archive.manifest.json');
    const manifest = JSON.parse(readFileSync(file, 'utf8'));
    const [first, second] = manifest.order;
    // Principal em vídeo, sem `ext` nem `formats`; auxiliares em vídeo e em imagem.
    const { ext: _ext, formats: _formats, ...main } = manifest.items[first];
    manifest.items[first] = {
      ...main,
      key: 'archive/filme-abc.mp4',
      images: [
        { key: 'archive/filme-aux-def.webm', width: 1920, height: 1080 },
        { key: 'archive/filme-aux-img', width: 800, height: 600, ext: 'jpg', formats: [] },
      ],
    };
    manifest.items[second].images = [{ key: 'archive/outra-aux.mp4', width: 1080, height: 1350 }];
    writeFileSync(file, JSON.stringify(manifest));

    const asked: string[] = [];
    const server = createServer((req, res) => {
      asked.push((req.url ?? '').slice(1));
      res.writeHead(200).end();
    }).listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    try {
      const child = spawn(
        process.execPath,
        ['--experimental-strip-types', 'scripts/check.ts', '--remote'],
        {
          cwd: PACKAGE_DIR,
          env: { ...process.env, GABI_DB_DIR: dir, PUBLIC_MEDIA_BASE_URL: base },
        }
      );
      let stderr = '';
      child.stderr.on('data', (chunk) => {
        stderr += chunk;
      });
      const [status] = await once(child, 'close');
      expect(stderr).not.toContain('erro:');
      expect(status).toBe(0);
      for (const key of [
        'archive/filme-abc.mp4',
        'archive/filme-aux-def.webm',
        'archive/outra-aux.mp4',
        'archive/filme-aux-img.jpg',
      ]) {
        expect(asked).toContain(key);
      }
      // Um vídeo não tem fallback nem derivados: nada de `<key>.jpg`, `.webp` ou `.avif`.
      expect(asked.filter((key) => /\.(mp4|webm)\./.test(key))).toEqual([]);
    } finally {
      server.close();
    }
  });

  it('confere o mesmo fallback que o site pede numa colagem do admin em WebP (#196)', () => {
    // Stem com `ext: 'webp'` e sem derivado: o site pede `<stem>.webp`, e o check também.
    const piece = { key: 'colagens/ceu-abc', ext: 'webp' as const, formats: [] };
    expect(colagensFallbackKey(piece.key, piece.ext)).toBe('colagens/ceu-abc.webp');
    const manifest = parseColagensManifest({
      version: 1,
      catalog: 'colagens',
      order: ['ceu'],
      items: { ceu: { id: 'ceu', alt: 'céu', width: 1, height: 1, ...piece } },
    });
    const [entry] = listColagensEntries(manifest, 'https://cdn.example');
    expect(entry.src).toBe('https://cdn.example/colagens/ceu-abc.webp');
    expect(entry.sources).toEqual([]);
    // A chave com extensão (peça antiga) passa como está; sem `ext`, `.jpg`, como no site.
    expect(colagensFallbackKey('colagens/antiga-abc.png', undefined)).toBe(
      'colagens/antiga-abc.png'
    );
    expect(colagensFallbackKey('colagens/sem-ext', undefined)).toBe('colagens/sem-ext.jpg');
  });
});
