import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

// O hook `.githooks/pre-push` (a única trava técnica local): push na main só com o escape do
// `/publicar-lote`, e tag `prod/*` (registro de produção, ADR 018, D5) só com o escape da promoção
// do dono (#518). Roda o hook de verdade, com as linhas que o git manda na entrada padrão.
const HOOK = join(dirname(fileURLToPath(import.meta.url)), '../../.githooks/pre-push');
const SHA = 'a'.repeat(40);
const ZERO = '0'.repeat(40);

/** Uma linha por ref, no formato do git: `<ref local> <sha local> <ref remota> <sha remoto>`. */
const line = (remote, local = SHA) => `refs/x ${local} ${remote} ${ZERO}`;

function push(lines, env = {}) {
  const clean = { ...process.env };
  delete clean.GABI_ALLOW_MAIN_PUSH;
  delete clean.GABI_ALLOW_PROD_TAG;
  const result = spawnSync('sh', [HOOK, 'origin', 'git@example.invalid:x.git'], {
    input: `${lines.join('\n')}\n`,
    env: { ...clean, ...env },
    encoding: 'utf8',
  });
  return { status: result.status, stderr: result.stderr };
}

describe('.githooks/pre-push', () => {
  it('branch comum e tag que não é prod/* passam', () => {
    assert.equal(push([line('refs/heads/lote/2026-11-25')]).status, 0);
    assert.equal(push([line('refs/tags/ssg-pages-final')]).status, 0);
    assert.equal(push([line('refs/tags/production/x'), line('refs/tags/v1')]).status, 0);
  });

  it('main: bloqueada sem o escape, liberada com GABI_ALLOW_MAIN_PUSH=1', () => {
    const main = push([line('refs/heads/main')]);
    assert.equal(main.status, 1);
    assert.match(main.stderr, /push na main bloqueado/);
    assert.equal(push([line('refs/heads/main')], { GABI_ALLOW_MAIN_PUSH: '1' }).status, 0);
    assert.equal(push([line('refs/heads/main')], { GABI_ALLOW_MAIN_PUSH: 'true' }).status, 1);
  });

  it('tag prod/*: criar, mover ou apagar é bloqueado sem o escape da promoção', () => {
    for (const lines of [
      [line('refs/tags/prod/2026-11-25-1')],
      // Apagar (`git push origin :refs/tags/prod/…`): o sha local é zero.
      [line('refs/tags/prod/2026-11-25-1', ZERO)],
      // `git push --tags` ou vários refspecs: basta uma tag prod/* no meio.
      [line('refs/heads/fix/1-x'), line('refs/tags/prod/2026-11-25-2'), line('refs/tags/v2')],
    ]) {
      const result = push(lines);
      assert.equal(result.status, 1, lines.join(' | '));
      assert.match(result.stderr, /as tags prod\/\* são o registro de produção/);
    }
  });

  it('um escape não libera o outro', () => {
    const tag = [line('refs/tags/prod/2026-11-25-1')];
    assert.equal(push(tag, { GABI_ALLOW_MAIN_PUSH: '1' }).status, 1);
    assert.equal(push(tag, { GABI_ALLOW_PROD_TAG: '1' }).status, 0);
    assert.equal(push([line('refs/heads/main')], { GABI_ALLOW_PROD_TAG: '1' }).status, 1);
    const both = [line('refs/heads/main'), line('refs/tags/prod/2026-11-25-1')];
    assert.equal(push(both, { GABI_ALLOW_PROD_TAG: '1' }).status, 1);
    assert.equal(push(both, { GABI_ALLOW_MAIN_PUSH: '1' }).status, 1);
    assert.equal(push(both, { GABI_ALLOW_MAIN_PUSH: '1', GABI_ALLOW_PROD_TAG: '1' }).status, 0);
  });
});
