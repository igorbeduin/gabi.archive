/**
 * Coleta das issues abertas pela REST do GitHub (#124), no formato do núcleo
 * (`select.mjs`). Só REST: na nuvem do Claude Code o GraphQL (e com ele
 * `gh repo view`, `gh issue …`, `gh pr …`) responde 403; `gh api repos/…` funciona.
 *
 * `api(path)` recebe um caminho relativo (`repos/o/r/issues?…`) e devolve o
 * JSON já lido; em produção é `gh api`, nos testes uma tabela de respostas.
 */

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

/** Mesma regra do roteiro `/work-next-issue` e da trama: `(?i)\b(closes|fixes|resolves) #N\b`. */
const CLOSING = /\b(?:closes|fixes|resolves) #(\d+)\b/gi;

/** Números das issues que o corpo de um PR fecha. */
export function closedIssues(body) {
  return [...new Set([...String(body ?? '').matchAll(CLOSING)].map((m) => Number(m[1])))];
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
      const hasBlockers = (issue.issue_dependencies_summary?.total_blocked_by ?? 1) > 0;
      return {
        number: issue.number,
        labels: issue.labels.map((label) => (typeof label === 'string' ? label : label.name)),
        subIssues: hasSubIssues
          ? paginate(api, `${base}/${issue.number}/sub_issues`).map((sub) => toNode(sub, slug))
          : [],
        blockedBy: hasBlockers
          ? paginate(api, `${base}/${issue.number}/dependencies/blocked_by`).map((blocker) =>
              toNode(blocker, slug)
            )
          : [],
        pullRequests: (pullRequests.get(issue.number) ?? []).sort((a, b) => a - b),
      };
    });
}
