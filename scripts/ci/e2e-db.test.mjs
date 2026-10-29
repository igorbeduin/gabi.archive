import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

// O banco de fixture dos E2E (#191) entra só no build do job `e2e`: o deploy publica com a base
// real do R2. Se um workflow de deploy, ou o build do `quality`, passar a usar localhost, falha.
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const read = (path) => readFileSync(join(ROOT, path), 'utf8');
const ci = read('.github/workflows/ci.yml');
/** O texto de um job do ci.yml (de `  nome:` até o próximo job). */
const job = (name) =>
  ci.split(/^ {2}(?=[a-z0-9-]+:$)/m).find((j) => j.startsWith(`${name}:`)) ?? '';

describe('banco de fixture só nos E2E (#191)', () => {
  it('os deploys não usam localhost nem trocam a base do banco', () => {
    for (const path of ['.github/workflows/deploy-web.yml', '.github/workflows/deploy-admin.yml']) {
      const text = read(path);
      assert.doesNotMatch(text, /localhost|127\.0\.0\.1/, path);
      assert.doesNotMatch(text, /PUBLIC_MEDIA_MANIFEST_BASE/, path);
    }
    for (const name of ['quality', 'deploy-admin', 'deploy-web']) {
      assert.doesNotMatch(job(name), /localhost|PUBLIC_MEDIA_MANIFEST_BASE/, `job ${name}`);
    }
  });

  it('o build do job e2e aponta o banco para o servidor de fixture do Playwright', () => {
    const e2e = job('e2e');
    assert.match(
      e2e,
      /- run: npm run build:web\n {8}env:\n {10}PUBLIC_MEDIA_MANIFEST_BASE: http:\/\/localhost:4399\/catalogs\n/
    );
    assert.equal((ci.match(/PUBLIC_MEDIA_MANIFEST_BASE/g) ?? []).length, 1);
    const config = read('apps/web/playwright.config.ts');
    assert.match(config, /command: 'node tests\/e2e\/fixtures\/catalog-server\.mjs'/);
    assert.match(
      read('apps/web/tests/e2e/fixtures/catalog-server.mjs'),
      /const CATALOG_PORT = 4399/
    );
    // O smoke do banco real fica fora da CI obrigatória.
    assert.match(config, /grepInvert: process\.env\.E2E_R2_DB === '1' \? undefined : \/@r2-db\//);
  });
});
