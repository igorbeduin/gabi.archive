import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

/**
 * PNG 1×1 dos testes numa fixture por pacote (#651): o mesmo base64 chegou a ser copiado em
 * oito specs do admin e em três testes do catálogo. Quem precisa dele importa de uma das duas
 * fixtures de `ALLOWED`; qualquer outro arquivo com o PNG 1×1 reprova, mesmo em `fixtures/`.
 *
 * A guarda procura o começo comum de todo PNG 1×1 em base64 (assinatura + IHDR com largura e
 * altura 1): pega o base64 de hoje e qualquer outro PNG 1×1 colado em linha.
 */
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');

/** Os únicos arquivos que podem ter o PNG 1×1 em base64. */
export const ALLOWED = [
  'apps/admin/tests/e2e/fixtures/read-route.ts',
  'packages/catalog/tests/fixtures/tiny-png.ts',
];

/** Montado em duas partes para este arquivo não casar com a própria busca. */
export const TINY_PNG_BASE64_PREFIX = ['iVBORw0KGgoAAAAN', 'SUhEUgAAAAEAAAAB'].join('');

const TEXT_FILE = /\.(astro|c?js|mjs|cts|mts|tsx?|json|md|ya?ml|html|s?css)$/;

/** Caminhos (do repositório) com o PNG 1×1 em base64 fora das fixtures permitidas. */
export function tinyPngOutsideFixtures(files) {
  return files
    .filter(({ path, text }) => text.includes(TINY_PNG_BASE64_PREFIX) && !ALLOWED.includes(path))
    .map(({ path }) => path);
}

/**
 * Arquivos de texto versionados ou novos (fora do `.gitignore`), com o conteúdo. Links
 * simbólicos ficam de fora (ex.: `CLAUDE.md` → `AGENTS.md`): o alvo já é lido pelo próprio
 * caminho, e um link para fora do repositório não é conteúdo do repositório.
 */
function repoTextFiles() {
  return execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
    cwd: ROOT,
    encoding: 'utf8',
  })
    .split('\0')
    .filter(
      (path) =>
        TEXT_FILE.test(path) &&
        existsSync(join(ROOT, path)) &&
        !lstatSync(join(ROOT, path)).isSymbolicLink()
    )
    .map((path) => ({ path, text: readFileSync(join(ROOT, path), 'utf8') }));
}

describe('PNG 1×1 dos testes só nas duas fixtures (#651)', () => {
  it('o prefixo é o começo do PNG 1×1 de hoje', () => {
    const png = Buffer.from(
      `${TINY_PNG_BASE64_PREFIX}CAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=`,
      'base64'
    );
    // Assinatura do PNG e IHDR com 1×1 (largura e altura em big-endian).
    assert.equal(png.subarray(1, 4).toString('latin1'), 'PNG');
    assert.equal(png.subarray(12, 16).toString('latin1'), 'IHDR');
    assert.equal(png.readUInt32BE(16), 1);
    assert.equal(png.readUInt32BE(20), 1);
  });

  it('reprova o base64 numa spec ou noutra fixture e aceita as duas permitidas', () => {
    const text = `const TINY = Buffer.from('${TINY_PNG_BASE64_PREFIX}CAQAAAC1', 'base64');`;
    assert.deepEqual(
      tinyPngOutsideFixtures([
        { path: 'apps/admin/tests/e2e/admin-x.spec.ts', text },
        { path: 'apps/admin/tests/e2e/fixtures/outra.ts', text },
        { path: 'apps/admin/tests/e2e/fixtures/read-route.ts', text },
        { path: 'packages/catalog/tests/fixtures/tiny-png.ts', text },
        { path: 'packages/catalog/tests/ingest-cli.test.ts', text: 'TINY_PNG' },
      ]),
      ['apps/admin/tests/e2e/admin-x.spec.ts', 'apps/admin/tests/e2e/fixtures/outra.ts']
    );
  });

  it('nenhum arquivo do repositório tem o PNG 1×1 fora das duas fixtures', () => {
    const files = repoTextFiles();
    const holders = files
      .filter(({ text }) => text.includes(TINY_PNG_BASE64_PREFIX))
      .map(({ path }) => path);
    // A varredura acha as duas fixtures: sem isso, um prefixo errado passaria em silêncio.
    for (const fixture of ALLOWED) {
      assert.ok(holders.includes(fixture), `a varredura não achou ${fixture}`);
    }
    assert.deepEqual(tinyPngOutsideFixtures(files), []);
  });
});
