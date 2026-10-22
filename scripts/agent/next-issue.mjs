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
        labels(first: 50) { totalCount nodes { name } }
        subIssues(first: 100) { totalCount nodes { number state } }
        blockedBy(first: 100) { totalCount nodes { number state repository { nameWithOwner } } }
      }
    }
  }
}`;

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

/** As conexões aninhadas não são paginadas: falhar alto em vez de truncar. */
function complete(connection, size, what, number) {
  if (connection.totalCount > size) {
    throw new Error(
      `#${number}: mais de ${size} ${what}; paginar a consulta antes de confiar na ordem`
    );
  }
  return connection.nodes;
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
        labels: complete(node.labels, 50, 'labels', node.number).map((label) => label.name),
        subIssues: complete(node.subIssues, 100, 'sub-issues', node.number),
        blockedBy: complete(node.blockedBy, 100, 'bloqueadoras', node.number).map((blocker) => ({
          number: blocker.number,
          state: blocker.state,
          ...(blocker.repository.nameWithOwner.toLowerCase() === slug.toLowerCase()
            ? {}
            : { foreign: blocker.repository.nameWithOwner }),
        })),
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
