import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

// O banco de fixture dos E2E (#191) entra só no passo `E2E build do site` do `quality` (o E2E está
// no mesmo job desde a #174): o deploy publica com a base real do R2. Se um workflow de deploy, ou o
// build de validação do `quality`, passar a usar localhost, falha.
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const read = (path) => readFileSync(join(ROOT, path), 'utf8');
const ci = read('.github/workflows/ci.yml');
/** O texto de um job do ci.yml (de `  nome:` até o próximo job). */
const job = (name) =>
  ci.split(/^ {2}(?=[a-z0-9-]+:$)/m).find((j) => j.startsWith(`${name}:`)) ?? '';
/** Os passos de um job, sem os comentários: o texto de cada `- …` até o próximo. */
const steps = (name) =>
  job(name)
    .replace(/^\s*#.*\n/gm, '')
    .split(/\n(?= {6}- )/)
    .slice(1);

describe('banco de fixture só nos E2E (#191)', () => {
  it('os deploys não usam localhost nem trocam a base do banco', () => {
    for (const path of [
      '.github/workflows/deploy-web.yml',
      '.github/workflows/deploy-admin.yml',
      // A promoção refaz o admin de produção no Actions (#518).
      '.github/workflows/promote.yml',
    ]) {
      const text = read(path);
      assert.doesNotMatch(text, /localhost|127\.0\.0\.1/, path);
      assert.doesNotMatch(text, /PUBLIC_MEDIA_MANIFEST_BASE/, path);
    }
    for (const name of ['deploy-admin', 'deploy-web']) {
      assert.doesNotMatch(job(name), /localhost|PUBLIC_MEDIA_MANIFEST_BASE/, `job ${name}`);
    }
    // Só o passo do build dos E2E troca a base; o build de validação do quality usa a real.
    const withBase = steps('quality').filter((step) =>
      /localhost|PUBLIC_MEDIA_MANIFEST_BASE/.test(step)
    );
    assert.equal(withBase.length, 1, withBase.join('\n---\n'));
    assert.match(withBase[0] ?? '', /^ {6}- name: E2E build do site\n/);
  });

  it('o build dos E2E aponta o banco para o servidor de fixture do Playwright', () => {
    const build =
      steps('quality').find((step) => step.startsWith('      - name: E2E build do site\n')) ?? '';
    assert.match(
      build,
      /run: npm run build:web\n {8}env:\n {10}PUBLIC_MEDIA_MANIFEST_BASE: http:\/\/localhost:4399\/catalogs/
    );
    assert.match(build, /if: steps\.plan\.outputs\.e2e == 'true'/);
    assert.equal((ci.match(/PUBLIC_MEDIA_MANIFEST_BASE/g) ?? []).length, 1);
    // `E2E_R2_MEDIA=0` tira os `@r2-media` (só para quem não tem rede para o R2, #821): no CI, nunca.
    assert.doesNotMatch(ci, /E2E_R2_MEDIA/);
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
