import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { deploys, lastGreenSha, needsE2e, plan, verifiedByPr } from './plan.mjs';

// Plano do CI (#164): o que pula e o que roda.

const SHA = 'c0ffee';
const HEAD = 'head1';
const merged = { merged_at: '2026-10-28T12:00:00Z', merge_commit_sha: SHA, head: { sha: HEAD } };
const run = { id: 7, head_sha: HEAD, status: 'completed' };
const job = (name, conclusion) => ({ name, status: 'completed', conclusion });
const green = [job('quality', 'success'), job('e2e', 'success')];
const web = { admin: false, web: true };
const none = { admin: false, web: false };
/** O caso verificado; cada teste muda uma peça. */
const base = {
  sha: SHA,
  tree: 't1',
  pulls: [merged],
  headTree: 't1',
  run,
  jobs: green,
  deploy: web,
};

describe('verifiedByPr', () => {
  it('tree igual ao head de um PR com o run do ci.yml verde: verificado', () => {
    assert.equal(verifiedByPr(base), true);
  });

  it('push de lote, sem PR: roda tudo', () => {
    assert.equal(verifiedByPr({ ...base, pulls: [] }), false);
  });

  it('tree diferente do head do PR (a main andou no merge): roda tudo', () => {
    assert.equal(verifiedByPr({ ...base, headTree: 't2' }), false);
  });

  it('PR aberto ou de outro commit não conta', () => {
    assert.equal(verifiedByPr({ ...base, pulls: [{ ...merged, merged_at: null }] }), false);
    assert.equal(verifiedByPr({ ...base, pulls: [{ ...merged, merge_commit_sha: 'x' }] }), false);
  });

  it('sem run do ci.yml no head, run de outro commit ou ainda rodando: roda tudo', () => {
    assert.equal(verifiedByPr({ ...base, run: undefined }), false);
    assert.equal(verifiedByPr({ ...base, run: { ...run, head_sha: 'outro' } }), false);
    assert.equal(verifiedByPr({ ...base, run: { ...run, status: 'in_progress' } }), false);
  });

  it('job vermelho, incompleto ou ausente no run: roda tudo', () => {
    for (const jobs of [
      [job('quality', 'success'), job('e2e', 'failure')],
      [job('quality', 'failure'), job('e2e', 'skipped')],
      [job('quality', 'success'), { ...job('e2e', null), status: 'in_progress' }],
      [job('quality', 'success')],
      [],
    ]) {
      assert.equal(verifiedByPr({ ...base, jobs }), false, JSON.stringify(jobs));
    }
  });

  it('e2e pulado no PR só vale se o push não faz deploy (senão publicaria sem E2E)', () => {
    const skipped = [job('quality', 'success'), job('e2e', 'skipped')];
    assert.equal(verifiedByPr({ ...base, jobs: skipped, deploy: web }), false);
    assert.equal(verifiedByPr({ ...base, jobs: skipped, deploy: none }), true);
  });

  it('tree ausente (resposta incompleta da API): roda tudo', () => {
    assert.equal(verifiedByPr({ ...base, tree: undefined, headTree: undefined }), false);
  });
});

describe('needsE2e e deploys', () => {
  it('PR só de documentação da raiz, docs, roteiro ou scripts/agent: sem E2E', () => {
    assert.equal(
      needsE2e(['README.md', 'docs/a.md', '.claude/commands/x.md', 'scripts/agent/y.mjs']),
      false
    );
  });

  it('código, workflow, README dentro de apps ou packages, ou diff desconhecido: com E2E', () => {
    for (const files of [
      ['docs/a.md', 'apps/web/src/x.ts'],
      ['.github/workflows/ci.yml'],
      ['scripts/ci/plan.mjs'],
      ['apps/web/README.md'],
      ['packages/catalog/fixtures/obra/README.md'],
      null,
    ]) {
      assert.equal(needsE2e(files), true, JSON.stringify(files));
    }
  });

  it('deploys seguem os caminhos do antigo job changes', () => {
    assert.deepEqual(deploys(['apps/admin/src/x.ts']), { admin: true, web: false });
    assert.deepEqual(deploys(['apps/web/src/x.ts']), { admin: false, web: true });
    assert.deepEqual(deploys(['apps/web/public/a.png']), { admin: true, web: true });
    assert.deepEqual(deploys(['package-lock.json']), { admin: true, web: true });
    assert.deepEqual(deploys(['docs/a.md']), { admin: false, web: false });
    assert.deepEqual(deploys(null), { admin: true, web: true });
  });
});

describe('lastGreenSha', () => {
  const r = (head_sha, conclusion, created_at, status = 'completed') => ({
    head_sha,
    conclusion,
    created_at,
    status,
  });

  it('o commit do run verde mais recente da main; cancelado ou vermelho não conta', () => {
    const runs = [
      r('m1', 'success', '2026-10-28T10:00:00Z'),
      r('m2', 'cancelled', '2026-10-28T11:00:00Z'),
      r('m3', 'failure', '2026-10-28T12:00:00Z'),
      r('m0', 'success', '2026-10-28T09:00:00Z'),
      r('m4', null, '2026-10-28T13:00:00Z', 'in_progress'),
    ];
    assert.equal(lastGreenSha(runs), 'm1');
  });

  it('sem run verde: null (os dois deploys)', () => {
    assert.equal(lastGreenSha([]), null);
    assert.equal(lastGreenSha([r('m2', 'cancelled', '2026-10-28T11:00:00Z')]), null);
  });
});

describe('plan', () => {
  it('push de lote (sem PR): tudo roda, inclusive o E2E, mesmo só com documentação', () => {
    assert.deepEqual(plan({ event: 'push', files: ['apps/web/src/x.ts'], verified: false }), {
      verified: false,
      e2e: true,
      admin: false,
      web: true,
    });
    assert.equal(plan({ event: 'push', files: ['docs/a.md'], verified: false }).e2e, true);
  });

  it('push verificado por PR: pula validação e E2E, mantém os deploys', () => {
    assert.deepEqual(plan({ event: 'push', files: ['apps/web/src/x.ts'], verified: true }), {
      verified: true,
      e2e: false,
      admin: false,
      web: true,
    });
  });

  it('PR nunca é "verificado" nem faz deploy; só documentação pula o E2E', () => {
    assert.deepEqual(plan({ event: 'pull_request', files: ['docs/a.md'], verified: true }), {
      verified: false,
      e2e: false,
      admin: false,
      web: false,
    });
  });
});

describe('ci.yml usa o plano (#164)', () => {
  const ci = readFileSync(new URL('../../.github/workflows/ci.yml', import.meta.url), 'utf8');
  /** O bloco de um job, até o próximo job. */
  const block = (name) => {
    const start = ci.indexOf(`\n  ${name}:\n`);
    const next = ci.slice(start + 1).search(/\n {2}[a-z][\w-]*:\n/);
    return next === -1 ? ci.slice(start) : ci.slice(start, start + 1 + next + 1);
  };

  it('o plano roda primeiro no quality, e toda validação do quality depende dele', () => {
    const quality = block('quality');
    assert.match(quality, /- id: plan[\s\S]*run: node scripts\/ci\/plan\.mjs/);
    const runs = [...quality.matchAll(/^ {8}run: (npm .*)$/gm)].map((m) => m[1]);
    assert.ok(runs.length >= 7, runs.join(', '));
    const guarded = [
      ...quality.matchAll(/if: steps\.plan\.outputs\.verified != 'true'\n {8}(?:uses|run): (.*)/g),
    ];
    assert.equal(guarded.length, runs.length + 1, 'setup-node e cada npm só rodam sem verificação');
  });

  it('o e2e só roda quando o plano pede', () => {
    assert.match(block('e2e'), /needs: quality\n {4}if: needs\.quality\.outputs\.e2e == 'true'/);
  });

  it('cada deploy exige push, quality verde, e2e verde ou pulado e o próprio output do plano', () => {
    for (const [name, output] of [
      ['deploy-admin', 'admin'],
      ['deploy-web', 'web'],
    ]) {
      const deploy = block(name);
      assert.match(deploy, /!cancelled\(\) && github\.event_name == 'push'/, name);
      assert.match(deploy, /needs\.quality\.result == 'success'/, name);
      assert.match(
        deploy,
        /\(needs\.e2e\.result == 'success' \|\| needs\.e2e\.result == 'skipped'\)/,
        name
      );
      assert.match(deploy, new RegExp(`needs\\.quality\\.outputs\\.${output} == 'true'`), name);
      assert.doesNotMatch(deploy, /always\(\)/, name);
    }
  });

  it('a main roda um CI por vez, sem cancelar; o PR cancela o anterior', () => {
    assert.match(ci, /format\('ci-pr-\{0\}', github\.event\.pull_request\.number\) \|\| 'ci-main'/);
    assert.match(ci, /cancel-in-progress: \$\{\{ github\.event_name == 'pull_request' \}\}/);
  });
});
