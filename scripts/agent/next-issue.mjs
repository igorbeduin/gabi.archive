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
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fetchOpenIssues, slugFromRemote } from './collect.mjs';
import { selectNextIssue } from './select.mjs';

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

function main() {
  const input = flag('input');
  const issues = input
    ? JSON.parse(readFileSync(input, 'utf8'))
    : fetchOpenIssues(repoSlug(), ghApi);
  const dump = flag('dump');
  if (dump) {
    writeFileSync(dump, `${JSON.stringify(issues, null, 2)}\n`);
  }
  process.stdout.write(`${JSON.stringify(selectNextIssue(issues), null, 2)}\n`);
}

main();
