import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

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
});
