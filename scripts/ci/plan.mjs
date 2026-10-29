// Plano do CI (#164): decide, antes de gastar minutos, o que este evento precisa rodar.
// - PR: validação inteira; E2E só se mudou algo que ele cobre (não só documentação ou roteiro).
// - Push na main com o tree igual ao head de um PR cuja CI do `ci.yml` passou → só o deploy
//   (`verified`). Qualquer outro push (o de lote, sem PR; tree diferente; falha da API) roda tudo,
//   inclusive o E2E.
// - No push, quais deploys (admin, web) o diff pede (antes era o job `changes`). O diff é contra o
//   último commit da main com o CI verde, não contra o `before`: um run cancelado na fila da
//   `concurrency` não deixa mudança sem publicar.
// Lógica pura exportada para o teste; o `main` só junta git, API e $GITHUB_OUTPUT.
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * Arquivos que o E2E não cobre: documentação da raiz e de `docs/`, o roteiro (`.claude/`) e
 * `scripts/agent/` (testado no quality). Nada de `apps/` nem `packages/`: um README ali pode ser
 * fixture ou ir para o deploy.
 */
const NO_E2E = /^(?:[^/]+\.md$|docs\/|\.claude\/|scripts\/agent\/)/;
const SHARED = 'packages/|package(-lock)?\\.json$|\\.node-version$|\\.github/workflows/ci\\.yml$';
const ADMIN = new RegExp(
  `^(apps/admin/|apps/web/public/|\\.github/workflows/deploy-admin\\.yml$|${SHARED})`
);
const WEB = new RegExp(`^(apps/web/|\\.github/workflows/deploy-web\\.yml$|${SHARED})`);
const API_TIMEOUT_MS = 15_000;

/** O E2E precisa rodar num PR? Sem a lista de arquivos (diff indisponível), roda. */
export function needsE2e(files) {
  return files === null || files.some((file) => !NO_E2E.test(file));
}

/** Deploys que o diff do push pede; sem a lista (primeiro push, force push), os dois. */
export function deploys(files) {
  if (files === null) {
    return { admin: true, web: true };
  }
  return { admin: files.some((f) => ADMIN.test(f)), web: files.some((f) => WEB.test(f)) };
}

/** Passos de E2E que o `quality` roda (#174): o plano e o `/publicar-lote` leem por estes nomes. */
export const E2E_STEPS = ['E2E site', 'E2E admin'];

/**
 * O E2E do run do PR: `success` se os passos `E2E site` e `E2E admin` do `quality` passaram,
 * `skipped` se o plano os pulou (os dois pulados), e `null` em qualquer outro caso (passo ausente
 * nunca conta como pulado). Um run de antes da #174, sem os passos e com o job `e2e` separado,
 * vale pela conclusão desse job.
 */
export function e2eOfRun(jobs) {
  const quality = jobs.find((j) => j.name === 'quality' && j.status === 'completed');
  const steps = E2E_STEPS.map((name) => (quality?.steps ?? []).find((step) => step.name === name));
  // O job `e2e` separado só vale num run sem nenhum dos passos novos (de antes da #174).
  const legacy = jobs.find((j) => j.name === 'e2e' && j.status === 'completed');
  if (legacy && steps.every((step) => step === undefined)) {
    return legacy.conclusion === 'success' || legacy.conclusion === 'skipped'
      ? legacy.conclusion
      : null;
  }
  if (steps.every((step) => step?.conclusion === 'success')) {
    return 'success';
  }
  return steps.every((step) => step?.conclusion === 'skipped') ? 'skipped' : null;
}

/**
 * O commit da main já foi validado num PR? Só quando um PR mergeado gerou exatamente este commit,
 * o tree do commit é igual ao do head do PR e o run mais recente do `ci.yml` nesse head (lido pela
 * API do Actions, não por check-runs com o mesmo nome, que outro workflow poderia criar) terminou
 * com `quality` em `success` e o E2E dele (`e2eOfRun`) em `success`. E2E pulado só vale quando
 * este push não faz deploy: senão o deploy publicaria o tree inteiro sem E2E.
 */
export function verifiedByPr({ sha, tree, pulls, headTree, run, jobs, deploy }) {
  const pr = pulls.find((p) => p.merged_at && p.merge_commit_sha === sha);
  if (!pr || !tree || !headTree || tree !== headTree) {
    return false;
  }
  if (!run || run.head_sha !== pr.head.sha || run.status !== 'completed') {
    return false;
  }
  const quality = jobs.find((j) => j.name === 'quality' && j.status === 'completed');
  const e2e = e2eOfRun(jobs);
  const e2eOk = e2e === 'success' || (e2e === 'skipped' && !deploy.admin && !deploy.web);
  return quality?.conclusion === 'success' && e2eOk;
}

/**
 * Base do diff do push: o commit do run mais recente do `ci.yml` na main que terminou em `success`
 * (o último que validou e publicou). Sem um run assim, `null`: os dois deploys.
 */
export function lastGreenSha(runs) {
  const green = runs
    .filter((r) => r.status === 'completed' && r.conclusion === 'success')
    .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  return green[0]?.head_sha ?? null;
}

/** O plano inteiro, a partir do que o evento informa. */
export function plan({ event, files, verified }) {
  if (event !== 'push') {
    return { verified: false, e2e: needsE2e(files), admin: false, web: false };
  }
  const deploy = deploys(files);
  return { verified, e2e: !verified, admin: deploy.admin, web: deploy.web };
}

const git = (...args) =>
  execFileSync('git', ['-c', 'core.quotePath=false', ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }).trim();

/**
 * Arquivos entre `from` e `to`; `null` (os dois deploys, E2E) se `from` não está no clone ou não é
 * ancestral de `to`: um rerun manual de um run antigo depois de um verde mais novo não pode virar
 * um diff invertido que escolhe os deploys.
 */
function changedFiles(from, to) {
  try {
    git('cat-file', '-e', `${from}^{commit}`);
    git('merge-base', '--is-ancestor', from, to);
  } catch {
    return null;
  }
  return git('diff', '--name-only', from, to).split('\n').filter(Boolean);
}

async function api(path) {
  const response = await fetch(`https://api.github.com/repos/${process.env.REPO}/${path}`, {
    headers: {
      authorization: `Bearer ${process.env.GH_TOKEN}`,
      accept: 'application/vnd.github+json',
    },
    signal: AbortSignal.timeout(API_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`GitHub ${response.status} em ${path}`);
  }
  return response.json();
}

/** O run mais recente do `ci.yml` disparado pelo PR nesse head. */
async function latestCiRun(head) {
  const { workflow_runs: runs = [] } = await api(
    `actions/workflows/ci.yml/runs?head_sha=${head}&event=pull_request&per_page=20`
  );
  return runs.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))[0];
}

async function prVerified(sha, deploy) {
  const pulls = await api(`commits/${sha}/pulls`);
  const pr = pulls.find((p) => p.merged_at && p.merge_commit_sha === sha);
  if (!pr) {
    return false;
  }
  const [commit, head, run] = await Promise.all([
    api(`git/commits/${sha}`),
    api(`git/commits/${pr.head.sha}`),
    latestCiRun(pr.head.sha),
  ]);
  const jobs = run ? ((await api(`actions/runs/${run.id}/jobs?filter=latest`)).jobs ?? []) : [];
  return verifiedByPr({
    sha,
    tree: commit.tree?.sha,
    pulls,
    headTree: head.tree?.sha,
    run,
    jobs,
    deploy,
  });
}

async function lastGreenMain() {
  const { workflow_runs: runs = [] } = await api(
    'actions/workflows/ci.yml/runs?branch=main&event=push&status=success&per_page=20'
  );
  return lastGreenSha(runs);
}

async function main() {
  const { EVENT: event, SHA: sha, BASE: base, GITHUB_OUTPUT: output } = process.env;
  // Push: contra o último verde da main (falha da API → `null`, os dois deploys); PR: contra a base.
  const from = event === 'push' ? await lastGreenMain().catch(() => null) : base;
  const files = from ? changedFiles(from, sha) : null;
  // Falha da API não pode pular validação: na dúvida, roda tudo.
  const verified =
    event === 'push' ? await prVerified(sha, deploys(files)).catch(() => false) : false;
  const result = plan({ event, files, verified });
  console.log(JSON.stringify({ event, files: files?.length ?? null, ...result }));
  const lines = Object.entries(result).map(([key, value]) => `${key}=${value}`);
  appendFileSync(output, `${lines.join('\n')}\n`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await main();
}
