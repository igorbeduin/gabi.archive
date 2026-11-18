import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

// O Playwright não aceita `isMobile` no Firefox, e o projeto `firefox` existe no
// `apps/web/playwright.config.ts`: todo `test.use({ … isMobile: true … })` precisa pular o Firefox
// logo em seguida, no mesmo bloco (#436). O CI roda só `--project=chromium` e não sentiria. Um
// `devices['…']` de celular também liga o `isMobile` sem escrever o literal: conta igual.
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const SKIP = "browserName === 'firefox'";
const MOBILE = /isMobile:\s*true|devices\[/;

/** Linhas (1-based) com `isMobile: true` (ou `devices[…]`) sem o pulo do Firefox nas 3 seguintes. */
export function unskippedMobile(source) {
  const lines = source.split('\n');
  return lines.flatMap((line, index) =>
    MOBILE.test(line) && !lines.slice(index, index + 4).some((l) => l.includes(SKIP))
      ? [index + 1]
      : []
  );
}

/** As specs de `apps/<app>/tests/e2e/`, com subpastas (o mesmo jeito da guarda irmã, #304). */
function specFiles() {
  const walk = (dir) =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        return walk(path);
      }
      return entry.name.endsWith('.spec.ts') ? [path] : [];
    });
  return readdirSync(join(ROOT, 'apps'), { withFileTypes: true })
    .filter((app) => app.isDirectory())
    .flatMap((app) => {
      try {
        return walk(join(ROOT, 'apps', app.name, 'tests', 'e2e'));
      } catch {
        return [];
      }
    });
}

describe('E2E com isMobile pulam o Firefox (#436)', () => {
  it('acusa isMobile (ou devices[…]) sem o pulo e aceita com ele', () => {
    assert.deepEqual(unskippedMobile("test.use({ isMobile: true });\ntest('x', () => {});"), [1]);
    assert.deepEqual(unskippedMobile("test.use({ ...devices['Pixel 5'] });"), [1]);
    assert.deepEqual(
      unskippedMobile(
        `test.use({ isMobile: true });\ntest.skip(({ browserName }) => ${SKIP}, 'x');`
      ),
      []
    );
  });

  it('nenhuma spec dos apps usa isMobile sem pular o Firefox', () => {
    const files = specFiles();
    // Achou as specs dos dois apps: uma pasta renomeada não deixa a guarda passar vazia.
    assert.ok(files.some((file) => file.includes(join('apps', 'web', 'tests', 'e2e'))));
    assert.ok(files.some((file) => file.includes(join('apps', 'admin', 'tests', 'e2e'))));
    const offenders = files.flatMap((file) =>
      unskippedMobile(readFileSync(file, 'utf8')).map(
        (line) => `${file.slice(ROOT.length + 1)}:${line}`
      )
    );
    assert.deepEqual(offenders, []);
  });
});
