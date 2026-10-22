#!/usr/bin/env node
/**
 * Próxima issue do agente autônomo (#102, ADR 012).
 *
 *   npm run agent:next-issue                 # lê o GitHub via `gh api graphql`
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
import { selectNextIssue } from './select.mjs';

const QUERY = `
query($owner: String!, $name: String!, $cursor: String) {
  repository(owner: $owner, name: $name) {
    issues(states: OPEN, first: 100, after: $cursor) {
      pageInfo { hasNextPage endCursor }
      nodes {
        number
        labels(first: 50) { nodes { name } }
        subIssues(first: 100) { nodes { number state } }
        blockedBy(first: 100) { nodes { number state } }
      }
    }
  }
}`;

function flag(name) {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

function repoSlug() {
  const fromEnv = process.env.GITHUB_REPOSITORY;
  if (fromEnv) {
    return fromEnv;
  }
  return execFileSync('gh', ['repo', 'view', '--json', 'nameWithOwner', '--jq', '.nameWithOwner'], {
    encoding: 'utf8',
  }).trim();
}

/** Issues abertas no formato do núcleo (`select.mjs`). */
function fetchOpenIssues(slug = repoSlug()) {
  const [owner, name] = slug.split('/');
  const issues = [];
  let cursor = null;
  do {
    const args = [
      'api',
      'graphql',
      '-f',
      `query=${QUERY}`,
      '-F',
      `owner=${owner}`,
      '-F',
      `name=${name}`,
    ];
    if (cursor) {
      args.push('-F', `cursor=${cursor}`);
    }
    const page = JSON.parse(execFileSync('gh', args, { encoding: 'utf8' })).data.repository.issues;
    for (const node of page.nodes) {
      issues.push({
        number: node.number,
        labels: node.labels.nodes.map((label) => label.name),
        subIssues: node.subIssues.nodes,
        blockedBy: node.blockedBy.nodes,
      });
    }
    cursor = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null;
  } while (cursor);
  return issues;
}

function main() {
  const input = flag('input');
  const issues = input ? JSON.parse(readFileSync(input, 'utf8')) : fetchOpenIssues();
  const dump = flag('dump');
  if (dump) {
    writeFileSync(dump, `${JSON.stringify(issues, null, 2)}\n`);
  }
  process.stdout.write(`${JSON.stringify(selectNextIssue(issues), null, 2)}\n`);
}

main();
