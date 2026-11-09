import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

/**
 * Espera fixa nos E2E (#304): `waitForTimeout` deixa o teste lento quando sobra tempo e instável
 * quando falta (runner lento do CI). Troque por uma condição (`expect(...).toHave…`,
 * `expect.poll`, `waitForFunction`, `waitForResponse`). Só fica a espera em que o tempo passar é o
 * próprio objeto do teste, com o motivo na mesma linha: `// espera-fixa: <motivo>`.
 */
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');

/** Linhas (1-based) com `waitForTimeout(` sem `// espera-fixa: <motivo>` na mesma linha. */
export function unjustifiedFixedWaits(text) {
  return text
    .split('\n')
    .flatMap((line, index) =>
      line.includes('waitForTimeout(') && !/\/\/\s*espera-fixa:\s*\S/.test(line) ? [index + 1] : []
    );
}

/** Todos os `.ts` de `apps/<app>/tests/e2e/`, com subpastas (fixtures incluídas). */
function e2eFiles() {
  const walk = (dir) =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        return walk(path);
      }
      return entry.name.endsWith('.ts') ? [path] : [];
    });
  return readdirSync(join(ROOT, 'apps'), { withFileTypes: true })
    .filter((app) => app.isDirectory())
    .flatMap((app) => {
      const dir = join(ROOT, 'apps', app.name, 'tests', 'e2e');
      try {
        return walk(dir);
      } catch {
        return [];
      }
    });
}

describe('E2E sem espera fixa sem motivo (#304)', () => {
  it('reprova waitForTimeout sem o comentário espera-fixa na mesma linha', () => {
    const sample = [
      'await page.waitForTimeout(400);',
      'await page.waitForTimeout(1000); // espera-fixa: provar a ausência de beacon',
      'await page.waitForTimeout(200); // espera-fixa:',
      'await expect(item).toBeVisible();',
    ].join('\n');
    assert.deepEqual(unjustifiedFixedWaits(sample), [1, 3]);
  });

  it('nenhum E2E dos apps tem espera fixa sem motivo', () => {
    const files = e2eFiles();
    assert.ok(
      files.some((path) => path.includes(join('apps', 'web', 'tests', 'e2e'))),
      'a varredura não achou os E2E do site'
    );
    assert.ok(
      files.some((path) => path.includes(join('apps', 'admin', 'tests', 'e2e'))),
      'a varredura não achou os E2E do admin'
    );
    const offenders = files.flatMap((path) =>
      unjustifiedFixedWaits(readFileSync(path, 'utf8')).map(
        (line) => `${relative(ROOT, path)}:${line}`
      )
    );
    assert.deepEqual(offenders, []);
  });
});
