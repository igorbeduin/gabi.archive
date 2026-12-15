import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

/**
 * #791: o `baseUrl` está obsoleto no TypeScript 6 (TS5101 no `tsc` direto) e para de funcionar
 * no 7. Os `paths` funcionam sem ele, relativos ao próprio `tsconfig.json`, e o Astro faz o mesmo
 * nos aliases do Vite. A guarda lê a config resolvida pelo `tsc --showConfig`, que inclui o que
 * vem pelo `extends`, de todo `tsconfig*.json` versionado.
 */
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const TSC = join(ROOT, 'node_modules/.bin/tsc');

const tsconfigs = execFileSync('git', ['ls-files', '*tsconfig*.json'], {
  cwd: ROOT,
  encoding: 'utf8',
})
  .split('\n')
  .filter(Boolean);

describe('tsconfig sem baseUrl (#791)', () => {
  it('acha os tsconfig do site e do admin', () => {
    assert.ok(tsconfigs.includes('apps/web/tsconfig.json'), tsconfigs.join(', '));
    assert.ok(tsconfigs.includes('apps/admin/tsconfig.json'), tsconfigs.join(', '));
  });

  for (const file of tsconfigs) {
    it(`${file} não usa baseUrl, nem pelo extends`, () => {
      const resolved = JSON.parse(
        execFileSync(TSC, ['--showConfig', '-p', file], { cwd: ROOT, encoding: 'utf8' })
      );
      assert.equal(resolved.compilerOptions?.baseUrl, undefined);
    });
  }
});
