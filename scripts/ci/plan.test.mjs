import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import {
  deploys,
  E2E_STEPS,
  e2eOfRun,
  lastGreenSha,
  needsE2e,
  plan,
  verifiedByPr,
} from './plan.mjs';

// Plano do CI (#164): o que pula e o que roda.

const SHA = 'c0ffee';
const HEAD = 'head1';
const merged = { merged_at: '2026-10-28T12:00:00Z', merge_commit_sha: SHA, head: { sha: HEAD } };
const run = { id: 7, head_sha: HEAD, status: 'completed' };
const job = (name, conclusion) => ({ name, status: 'completed', conclusion });
/** O `quality` com os passos de E2E dentro (#174), cada um com a sua conclusão. */
const quality = (conclusion, site, admin = site) => ({
  ...job('quality', conclusion),
  steps: [
    { name: 'Run npm test', conclusion: 'success' },
    { name: 'E2E site', conclusion: site },
    { name: 'E2E admin', conclusion: admin },
  ],
});
const green = [quality('success', 'success')];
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

  it('job vermelho, incompleto, ausente ou passo de E2E vermelho ou faltando: roda tudo', () => {
    for (const jobs of [
      [quality('success', 'failure')],
      [quality('success', 'success', 'failure')],
      [quality('success', 'success', 'skipped')],
      [{ ...quality('success', 'skipped'), steps: [{ name: 'E2E site', conclusion: 'skipped' }] }],
      [quality('failure', 'skipped')],
      [{ ...quality('success', 'success'), status: 'in_progress' }],
      [job('quality', 'success')],
      [],
    ]) {
      assert.equal(verifiedByPr({ ...base, jobs }), false, JSON.stringify(jobs));
    }
  });

  it('E2E pulado no PR só vale se o push não faz deploy (senão publicaria sem E2E)', () => {
    const skipped = [quality('success', 'skipped')];
    assert.equal(verifiedByPr({ ...base, jobs: skipped, deploy: web }), false);
    assert.equal(verifiedByPr({ ...base, jobs: skipped, deploy: none }), true);
  });

  it('run de antes da #174, com o job e2e separado, continua valendo pela conclusão dele', () => {
    const legacy = (e2e) => [job('quality', 'success'), job('e2e', e2e)];
    assert.equal(verifiedByPr({ ...base, jobs: legacy('success') }), true);
    assert.equal(verifiedByPr({ ...base, jobs: legacy('failure') }), false);
    assert.equal(verifiedByPr({ ...base, jobs: legacy('skipped'), deploy: web }), false);
    assert.equal(verifiedByPr({ ...base, jobs: legacy('skipped'), deploy: none }), true);
    // Um run com os passos novos não é decidido por um job `e2e` com o mesmo nome.
    assert.equal(
      e2eOfRun([quality('success', 'failure'), job('e2e', 'success')]),
      null,
      'passos vermelhos vencem o job legado'
    );
    assert.equal(
      e2eOfRun([job('quality', 'success'), { ...job('e2e', null), status: 'in_progress' }]),
      null
    );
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

  /** Os passos do quality: o texto de cada `- …` até o próximo. */
  const steps = () =>
    block('quality')
      .split(/\n(?= {6}- )/)
      .slice(1);
  const isE2e = (step) => /^ {6}- name: E2E /.test(step);

  it('o plano roda primeiro no quality, e toda validação do quality depende dele', () => {
    const quality = block('quality');
    assert.match(quality, /- id: plan[\s\S]*run: node scripts\/ci\/plan\.mjs/);
    const validation = steps().filter(
      (step) => !isE2e(step) && /\n {8}(?:run: npm |uses: actions\/setup-node)/.test(step)
    );
    assert.ok(validation.length >= 8, `${validation.length} passos`);
    for (const step of validation) {
      assert.match(step, /if: steps\.plan\.outputs\.verified != 'true'/, step);
    }
  });

  it('o E2E está no quality (#174), cada passo dele só roda quando o plano pede', () => {
    const e2e = steps().filter(isE2e);
    assert.ok(e2e.length >= 6, `${e2e.length} passos de E2E`);
    for (const step of e2e) {
      assert.match(step, /if: steps\.plan\.outputs\.e2e == 'true'/, step);
    }
    // Os passos que o plano e o /publicar-lote leem pelo nome existem, e não há mais o job `e2e`.
    for (const name of E2E_STEPS) {
      assert.ok(
        e2e.some((step) => step.startsWith(`      - name: ${name}\n`)),
        name
      );
    }
    assert.doesNotMatch(ci, /\n {2}e2e:\n/);
    // Um passo de E2E que falha não pode sair verde.
    assert.doesNotMatch(block('quality'), /continue-on-error/);
    // Todo passo que usa o Playwright é um passo `E2E …`, e todos vêm depois do `npm ci`.
    const all = steps();
    for (const step of all.filter((s) => /playwright|test:e2e/.test(s.replace(/^\s*#.*$/gm, '')))) {
      assert.ok(isE2e(step), step);
    }
    const npmCi = all.findIndex((s) => /run: npm ci$/m.test(s));
    assert.ok(npmCi >= 0 && all.findIndex(isE2e) > npmCi, 'E2E depois do npm ci');
    assert.match(block('quality'), /timeout-minutes: 45/);
  });

  it('cada deploy exige push, quality verde (com o E2E dentro) e o próprio output do plano', () => {
    for (const [name, output] of [
      ['deploy-admin', 'admin'],
      ['deploy-web', 'web'],
    ]) {
      const deploy = block(name);
      assert.match(deploy, /needs: \[quality\]/, name);
      assert.match(deploy, /!cancelled\(\) && github\.event_name == 'push'/, name);
      assert.match(deploy, /needs\.quality\.result == 'success'/, name);
      assert.doesNotMatch(deploy, /needs\.e2e/, name);
      assert.match(deploy, new RegExp(`needs\\.quality\\.outputs\\.${output} == 'true'`), name);
      assert.doesNotMatch(deploy, /always\(\)/, name);
    }
  });

  it('a main roda um CI por vez, sem cancelar; o PR cancela o anterior', () => {
    assert.match(ci, /format\('ci-pr-\{0\}', github\.event\.pull_request\.number\) \|\| 'ci-main'/);
    assert.match(ci, /cancel-in-progress: \$\{\{ github\.event_name == 'pull_request' \}\}/);
  });
});
