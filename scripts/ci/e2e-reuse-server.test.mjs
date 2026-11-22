import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

// Dois worktrees rodando E2E ao mesmo tempo (#425): com `reuseExistingServer` ligado, o segundo
// `playwright test` reaproveita em silêncio os servidores do primeiro e mede o build do outro
// checkout. Todo servidor dos E2E sobe do zero e falha com porta em uso. Confere o valor avaliado
// da config (importada): uma expressão ou um servidor montado fora do literal também contam (#505).
// E confere o texto: todo `reuseExistingServer` é o literal `false`, para uma expressão que depende
// do ambiente (`!process.env.CI`, `process.env.X === '1'`) não passar só porque o teste roda num
// ambiente em que ela dá `false`.
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');

describe('E2E nunca reaproveitam o servidor de outro checkout (#425)', () => {
  for (const path of ['apps/web/playwright.config.ts', 'apps/admin/playwright.config.ts']) {
    it(`${path}: todo webServer com reuseExistingServer: false`, async () => {
      const { default: config } = await import(pathToFileURL(join(ROOT, path)).href);
      const servers = [config.webServer ?? []].flat();
      assert.ok(servers.length > 0, 'nenhum webServer achado');
      assert.deepEqual(
        servers.map((server) => [server.command, server.reuseExistingServer]),
        servers.map((server) => [server.command, false])
      );
    });

    it(`${path}: todo reuseExistingServer no texto é o literal false`, () => {
      const text = readFileSync(join(ROOT, path), 'utf8');
      const values = [...text.matchAll(/reuseExistingServer\s*:\s*([^,\n}]+)/g)].map((m) =>
        m[1].trim()
      );
      assert.ok(values.length > 0, 'nenhum reuseExistingServer no texto');
      assert.deepEqual(
        values,
        values.map(() => 'false')
      );
    });
  }
});
