/**
 * Coleta das issues abertas pela REST do GitHub (#124), no formato do núcleo
 * (`select.mjs`). Só REST: na nuvem do Claude Code o GraphQL (e com ele
 * `gh repo view`, `gh issue …`, `gh pr …`) responde 403; `gh api repos/…` funciona.
 *
 * `api(path)` recebe um caminho relativo (`repos/o/r/issues?…`) e devolve o
 * JSON já lido; em produção é `gh api`, nos testes uma tabela de respostas.
 */

import { chooseMode, closedIssues, DELIVERED_LABEL, LOTE_BRANCH, loteDelivery } from './select.mjs';

const PER_PAGE = 100;

/** `owner/repo` a partir da URL do remote (ssh, https ou proxy `…/git/owner/repo`). */
export function slugFromRemote(url) {
  const match = /[/:]([^/:]+)\/([^/]+?)(?:\.git)?\/?$/.exec(url.trim());
  if (!match) {
    throw new Error(`não consegui ler owner/repo do remote: ${url}`);
  }
  return `${match[1]}/${match[2]}`;
}

/** Todas as páginas de uma lista REST (`per_page=100` até vir uma página curta). */
function paginate(api, path) {
  const items = [];
  const sep = path.includes('?') ? '&' : '?';
  for (let page = 1; ; page += 1) {
    const batch = api(`${path}${sep}per_page=${PER_PAGE}&page=${page}`);
    if (!Array.isArray(batch)) {
      throw new Error(`${path}: resposta não é uma lista`);
    }
    items.push(...batch);
    if (batch.length < PER_PAGE) {
      return items;
    }
  }
}

/** `https://api.github.com/repos/owner/repo` → `owner/repo`. */
const repoOf = (issue) => issue.repository_url.replace(/^.*\/repos\//, '');

const toNode = (issue, slug) => ({
  number: issue.number,
  state: String(issue.state).toUpperCase(),
  ...(repoOf(issue).toLowerCase() === slug.toLowerCase() ? {} : { foreign: repoOf(issue) }),
});

/**
 * Bloqueadora que o token não enxerga (#178, irmã da trama#64): aberta, para a issue sair da fila
 * (falha fechada). O motivo do `skipped` é o mesmo da trama, que lê a fila dos dois.
 */
const INACCESSIBLE_BLOCKER = Object.freeze({ number: 0, state: 'OPEN', inaccessible: true });

/**
 * As bloqueadoras de uma issue pela listagem, conferidas contra o resumo `total_blocked_by`. Item
 * nulo ou malformado vira inacessível; só o `closed` explícito libera; a repetida da paginação não
 * completa a contagem (e aberta em qualquer cópia vale aberta). Se o resumo conta mais do que a
 * listagem trouxe, falta alguma que o token não vê: uma inacessível basta.
 */
function blockersOf(api, path, slug, total) {
  const blockers = [];
  const listed = new Map();
  for (const item of paginate(api, path)) {
    const node = blockerNode(item, slug);
    if (node.inaccessible) {
      blockers.push(node);
      continue;
    }
    const key = `${(node.foreign ?? '').toLowerCase()}#${node.number}`;
    const seen = listed.get(key);
    if (!seen) {
      listed.set(key, node);
      blockers.push(node);
    } else if (node.state === 'OPEN') {
      seen.state = 'OPEN';
    }
  }
  if (missingBlocker(total, blockers)) {
    blockers.push(INACCESSIBLE_BLOCKER);
  }
  return blockers;
}

/**
 * Um item da listagem como nó: nulo ou malformado (sem repositório ou número) vira inacessível,
 * sem derrubar a coleta; só o `closed` explícito libera.
 */
function blockerNode(item, slug) {
  if (!item || typeof item.repository_url !== 'string' || !Number.isInteger(item.number)) {
    return INACCESSIBLE_BLOCKER;
  }
  const node = toNode(item, slug);
  node.state = node.state === 'CLOSED' ? 'CLOSED' : 'OPEN';
  return node;
}

/** O resumo conta mais do que a listagem trouxe (ou está fora do formato), sem inacessível ainda. */
function missingBlocker(total, blockers) {
  const short = Number.isNaN(total) || (total !== undefined && total > blockers.length);
  return short && !blockers.some((b) => b.inaccessible);
}

/** O `total_blocked_by` do resumo: `undefined` se ausente, `NaN` se fora do formato. */
function blockedByTotal(issue) {
  const raw = issue.issue_dependencies_summary?.total_blocked_by;
  if (raw === undefined) {
    return undefined;
  }
  return Number.isInteger(raw) && raw >= 0 ? raw : Number.NaN;
}

/** Issue → PRs abertos que a fecham (`#136`): issue com PR aberto sai da fila. */
function openPullRequestsByIssue(slug, api) {
  const byIssue = new Map();
  for (const pr of paginate(api, `repos/${slug}/pulls?state=open`)) {
    for (const number of closedIssues(pr.body)) {
      const prs = byIssue.get(number) ?? [];
      if (!prs.includes(pr.number)) {
        byIssue.set(number, [...prs, pr.number]);
      }
    }
  }
  return byIssue;
}

/** Issues abertas (sem PRs) com labels, sub-issues, bloqueadoras e PRs abertos que as fecham. */
export function fetchOpenIssues(slug, api) {
  const base = `repos/${slug}/issues`;
  const pullRequests = openPullRequestsByIssue(slug, api);
  // Paginação por número: uma issue aberta/fechada entre páginas pode repetir um item.
  const seen = new Set();
  return paginate(api, `${base}?state=open`)
    .filter((issue) => !issue.pull_request && !seen.has(issue.number) && seen.add(issue.number))
    .map((issue) => {
      // Os resumos vêm na listagem: só busca as relações de quem tem alguma.
      const hasSubIssues = (issue.sub_issues_summary?.total ?? 1) > 0;
      // Resumo ausente ou fora do formato conta como "pode ter": busca e fecha (#178).
      const total = blockedByTotal(issue);
      const hasBlockers = total === undefined || Number.isNaN(total) || total > 0;
      return {
        number: issue.number,
        labels: issue.labels.map((label) => (typeof label === 'string' ? label : label.name)),
        subIssues: hasSubIssues
          ? paginate(api, `${base}/${issue.number}/sub_issues`).map((sub) => toNode(sub, slug))
          : [],
        blockedBy: hasBlockers
          ? blockersOf(api, `${base}/${issue.number}/dependencies/blocked_by`, slug, total)
          : [],
        pullRequests: (pullRequests.get(issue.number) ?? []).sort((a, b) => a - b),
      };
    });
}

/**
 * O modo do agente (#751), pelo mesmo caminho e regra do passo 0 do roteiro remoto: uma página só
 * (100 ou mais issues é erro). `null` quando não há issue de modo válida do dono (vale `remote`).
 */
export function fetchMode(slug, api) {
  return chooseMode(
    api(
      `repos/${slug}/issues?labels=agent-mode&state=open&sort=created&direction=asc&per_page=${PER_PAGE}`
    )
  );
}

/**
 * Marca as issues `agent-delivered` que bloqueiam outra aberta e estão entregues no lote `branch`
 * (#751): `issue.lote = { branch, sha }`, pelo critério de `loteDelivery`. Só lê os comentários
 * dessas; com uma branch que não é de lote, não lê nada.
 */
export function annotateLoteDeliveries(slug, api, issues, branch, git) {
  if (!LOTE_BRANCH.test(String(branch))) {
    return issues;
  }
  const blockers = new Set(
    issues.flatMap((issue) =>
      (issue.blockedBy ?? []).filter((node) => !node.foreign).map((node) => node.number)
    )
  );
  for (const issue of issues) {
    if (!blockers.has(issue.number) || !(issue.labels ?? []).includes(DELIVERED_LABEL)) {
      continue;
    }
    let comments;
    try {
      comments = paginate(api, `repos/${slug}/issues/${issue.number}/comments`);
    } catch {
      continue; // sem os comentários, a bloqueadora continua bloqueando
    }
    const lote = loteDelivery(issue, comments, branch, git);
    if (lote) {
      issue.lote = lote;
    }
  }
  return issues;
}

const SHA = /^[0-9a-f]{7,40}$/;

/**
 * O que a coleta precisa saber do git para conferir a entrega no lote (#751). `run(args)` roda o
 * `git` sem shell e devolve a saída, ou `null` quando ele falha (falha fechada). Cada sha é
 * resolvido uma vez. O commit resolvido precisa **começar pelo sha da marca**: uma tag ou branch
 * com o nome do sha curto (o `rev-parse` prefere o ref) não passa por ele.
 */
export function loteGit(branch, run) {
  const commits = new Map();
  const commitOf = (sha) => {
    if (!SHA.test(String(sha))) {
      return null;
    }
    if (!commits.has(sha)) {
      const commit =
        run(['rev-parse', '--verify', '--quiet', '--end-of-options', `${sha}^{commit}`])?.trim() ??
        '';
      commits.set(sha, commit.startsWith(sha) ? commit : null);
    }
    return commits.get(sha);
  };
  return {
    inBranch: (sha) => {
      const commit = commitOf(sha);
      return (
        commit !== null &&
        LOTE_BRANCH.test(String(branch)) &&
        run(['merge-base', '--is-ancestor', commit, `refs/heads/${branch}`]) !== null
      );
    },
    message: (sha) => {
      const commit = commitOf(sha);
      return commit === null ? null : run(['log', '-1', '--format=%B', commit]);
    },
  };
}
