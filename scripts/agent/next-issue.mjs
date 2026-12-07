#!/usr/bin/env node
/**
 * Próxima issue do agente autônomo (#102, ADR 012).
 *
 *   npm run agent:next-issue                 # lê o GitHub pela REST (`gh api repos/…`)
 *   npm run agent:next-issue -- --input f.json  # usa um snapshot (testes, depuração)
 *   npm run agent:next-issue -- --dump f.json   # salva o snapshot lido do GitHub
 *
 * Só leitura: não muda label, não comenta. Imprime JSON com a issue escolhida
 * (`next`), a ordem completa com o motivo de cada posição, as que ficaram de
 * fora (`skipped`) e os ciclos de dependência (`cycles`). A rotina
 * `/work-next-issue` (#103) decide o que fazer com isso.
 *
 * Modo local (#751): o modo vem da issue `agent-mode` (mesma regra do passo 0 do roteiro) e a
 * branch de lote é a do checkout atual (`git symbolic-ref`, lida antes: fora de `lote/AAAA-MM-DD`
 * o modo nem é lido). Só com modo `local` e essa branch, uma bloqueadora entregue no lote conta
 * como resolvida. Qualquer falha na leitura do modo ou do git desliga isso (falha fechada): a
 * bloqueadora continua bloqueando.
 * O snapshot do `--dump` é `{ mode, loteBranch, issues }`; o `--input` aceita esse objeto ou a
 * lista de issues antiga (sem lote) e confia nele: é só depuração, nunca a escolha real.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import {
  annotateLoteDeliveries,
  fetchMode,
  fetchOpenIssues,
  loteGit,
  slugFromRemote,
} from './collect.mjs';
import { LOTE_BRANCH, selectNextIssue } from './select.mjs';

function flag(name) {
  const index = process.argv.indexOf(`--${name}`);
  if (index < 0) {
    return undefined;
  }
  const value = process.argv[index + 1];
  if (!value || value.startsWith('--')) {
    throw new Error(`--${name} precisa de um caminho de arquivo`);
  }
  return value;
}

/** Do ambiente ou do remote do git; nunca `gh repo view` (GraphQL, 403 na nuvem). */
function repoSlug() {
  const fromEnv = process.env.GITHUB_REPOSITORY;
  if (fromEnv) {
    return fromEnv;
  }
  return slugFromRemote(execFileSync('git', ['remote', 'get-url', 'origin'], { encoding: 'utf8' }));
}

// A listagem REST traz o corpo de cada issue: 100 por página passa fácil do 1 MB padrão.
const ghApi = (path) =>
  JSON.parse(execFileSync('gh', ['api', path], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 }));

/** `git` sem shell; `null` quando o comando falha (falha fechada). */
function git(args) {
  try {
    return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    return null;
  }
}

/**
 * Branch de lote e modo; na dúvida, `null` (sem lote). A branch vem primeiro: fora de uma
 * `lote/AAAA-MM-DD` (a nuvem, na `main`) o modo nem é lido.
 */
function loteContext(slug) {
  const branch = git(['symbolic-ref', '--quiet', '--short', 'HEAD'])?.trim() ?? '';
  if (!LOTE_BRANCH.test(branch)) {
    return { mode: null, loteBranch: null };
  }
  try {
    return { mode: fetchMode(slug, ghApi), loteBranch: branch };
  } catch (error) {
    process.stderr.write(`modo do agente não lido (${error.message}): sem lote\n`);
    return { mode: null, loteBranch: branch };
  }
}

/** Snapshot do `--input`: o objeto `{ mode, loteBranch, issues }` ou a lista antiga (sem lote). */
function readSnapshot(path) {
  const raw = JSON.parse(readFileSync(path, 'utf8'));
  if (Array.isArray(raw)) {
    return { mode: null, loteBranch: null, issues: raw };
  }
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.issues)) {
    throw new Error(
      `--input ${path}: esperava a lista de issues ou um objeto { mode, loteBranch, issues }`
    );
  }
  return raw;
}

function main() {
  const input = flag('input');
  let snapshot;
  if (input) {
    snapshot = readSnapshot(input);
  } else {
    const slug = repoSlug();
    const issues = fetchOpenIssues(slug, ghApi);
    const { mode, loteBranch } = loteContext(slug);
    if (mode === 'local') {
      annotateLoteDeliveries(slug, ghApi, issues, loteBranch, loteGit(loteBranch, git));
    }
    snapshot = { mode, loteBranch, issues };
  }
  const dump = flag('dump');
  if (dump) {
    writeFileSync(dump, `${JSON.stringify(snapshot, null, 2)}\n`);
  }
  const result = selectNextIssue(snapshot.issues, {
    mode: snapshot.mode,
    loteBranch: snapshot.loteBranch,
  });
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
}

main();
