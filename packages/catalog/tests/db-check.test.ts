import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
