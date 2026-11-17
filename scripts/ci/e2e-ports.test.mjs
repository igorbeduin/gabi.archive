import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

// Dois worktrees rodando E2E ao mesmo tempo (#425): com `reuseExistingServer` ligado, o segundo
// `playwright test` reaproveita em silêncio os servidores do primeiro e mede o build do outro
// checkout. Todo servidor dos E2E sobe do zero e falha com porta em uso.
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const read = (path) => readFileSync(join(ROOT, path), 'utf8');

describe('E2E nunca reaproveitam o servidor de outro checkout (#425)', () => {
  for (const path of ['apps/web/playwright.config.ts', 'apps/admin/playwright.config.ts']) {
    it(`${path}: todo webServer com reuseExistingServer: false`, () => {
      const text = read(path);
      const servers = text.match(/^\s*command: /gm) ?? [];
      const reuse = [...text.matchAll(/reuseExistingServer:\s*([^,\n]+)/g)].map((m) => m[1]);
      assert.ok(servers.length > 0, 'nenhum webServer achado');
      assert.equal(reuse.length, servers.length, 'todo webServer declara reuseExistingServer');
      assert.deepEqual(
        reuse,
        servers.map(() => 'false')
      );
    });
  }
});
