/**
 * Pré-triagem pelo agente (#147): quais issues em triagem precisam de um
 * comentário de pré-triagem. Porta da regra da trama (igorbeduin/trama,
 * `src/shared/pretriage.ts`, #77): marca e recomendação têm o mesmo formato
 * nos dois repositórios, porque a visão Triagem da trama lê os dois.
 * Formato: `docs/agents/triage-labels.md`, "Pré-triagem pelo agente".
 */
import { createHash } from 'node:crypto';
import { fetchOpenIssues } from './collect.mjs';

/** Issues de controle (modo do agente, lote local, #166): não são trabalho nem triagem. */
export const CONTROL_LABELS = ['agent-mode', 'agent-lote'];

/** Pré-triagens por execução do agente. */
export const MAX_PRETRIAGE_PER_RUN = 3;

/** Labels de fluxo: issue sem nenhuma delas (e sem sub-issues) está sem triagem. */
export const FLOW_LABELS = [
  'needs-triage',
  'needs-info',
  'ready-for-agent',
  'ready-for-human',
  'wontfix',
  'on-hold',
  'agent-wip',
  'agent-blocked',
];

const MARK = /^<!-- agent-pretriage(?:\s([^>]*?))?\s*-->/;
const DIGEST_LENGTH = 12;

const firstLine = (body) =>
  String(body ?? '')
    .split('\n', 1)[0]
    .trim();

/** Campos `sha`/`corpo` da marca na primeira linha do comentário, ou `null` (a `-rec` não é marca). */
export function pretriageMark(body) {
  const match = MARK.exec(firstLine(body));
  if (!match) {
    return null;
  }
  const fields = new Map();
  for (const token of (match[1] ?? '').split(/\s+/)) {
    const eq = token.indexOf('=');
    if (eq > 0) {
      fields.set(token.slice(0, eq), token.slice(eq + 1));
    }
  }
  return { sha: fields.get('sha') ?? null, corpo: fields.get('corpo') ?? null };
}

/** Comentário humano: a primeira linha não começa com uma marca `<!-- agent-… -->`. */
export function isHumanComment(body) {
  return !firstLine(body).startsWith('<!-- agent-');
}

/**
 * Resumo do corpo que vai na marca (`corpo=`): os 12 primeiros dígitos hex do
 * SHA-256 do corpo em UTF-8, com `\r\n` trocado por `\n` (`null` = texto vazio).
 */
export function bodyDigest(body) {
  const text = String(body ?? '').replace(/\r\n/g, '\n');
  return createHash('sha256').update(text, 'utf8').digest('hex').slice(0, DIGEST_LENGTH);
}

/** Só a conta do dono (com que o agente comenta) escreve pré-triagem que vale. */
const isPretriage = (comment) =>
  comment?.author_association === 'OWNER' && pretriageMark(comment.body) !== null;

const byTime = (comments) =>
  [...comments].sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at) || a.id - b.id);

/**
 * A issue precisa de pré-triagem (nova ou refeita): não há comentário do dono
 * com a marca, ou o mais novo deles não traz o `corpo=` do corpo atual, ou há
 * comentário humano depois dele.
 */
export function needsPretriage(comments, digest) {
  const sorted = byTime(comments);
  const last = sorted.findLastIndex(isPretriage);
  if (last < 0 || pretriageMark(sorted[last].body)?.corpo !== digest) {
    return true;
  }
  return sorted.slice(last + 1).some((comment) => isHumanComment(comment.body));
}

/**
 * Em triagem: `needs-triage`, ou sem label de fluxo, sem sub-issues, sem
 * bloqueadora aberta e sem PR aberto (mesma regra da visão Triagem da trama).
 * Recebe os nós de `fetchOpenIssues`; devolve da mais antiga para a mais nova.
 */
export function triageCandidates(issues) {
  return (
    issues
      .filter((issue) => {
        // Mesma regra da trama (#134): nem com `needs-triage`.
        if (issue.labels.some((label) => CONTROL_LABELS.includes(label))) {
          return false;
        }
        if (issue.labels.includes('needs-triage')) {
          return true;
        }
        return (
          !issue.labels.some((label) => FLOW_LABELS.includes(label)) &&
          issue.subIssues.length === 0 &&
          !issue.blockedBy.some((blocker) => blocker.state === 'OPEN') &&
          issue.pullRequests.length === 0
        );
      })
      // Número = ordem de criação no repositório (a trama ordena por `createdAt`; só difere em issue transferida).
      .sort((a, b) => a.number - b.number)
  );
}

/** Todas as páginas dos comentários de uma issue. */
function comments(api, path) {
  const items = [];
  for (let page = 1; ; page += 1) {
    const batch = api(`${path}?per_page=100&page=${page}`);
    if (!Array.isArray(batch)) {
      throw new Error(`${path}: resposta não é uma lista`);
    }
    items.push(...batch);
    if (batch.length < 100) {
      return items;
    }
  }
}

/**
 * `npm run -s agent:pretriage`: as candidatas, da mais antiga para a mais nova,
 * lendo corpo e comentários até achar `MAX_PRETRIAGE_PER_RUN` pendentes.
 * `corpo` é o resumo que vai na marca; `current`, as já atualizadas.
 */
export function listPretriage(slug, api) {
  const result = { pending: [], current: [] };
  for (const { number } of triageCandidates(fetchOpenIssues(slug, api))) {
    if (result.pending.length >= MAX_PRETRIAGE_PER_RUN) {
      break;
    }
    const { title, body } = api(`repos/${slug}/issues/${number}`);
    const corpo = bodyDigest(body);
    if (needsPretriage(comments(api, `repos/${slug}/issues/${number}/comments`), corpo)) {
      result.pending.push({ number, title, corpo });
    } else {
      result.current.push(number);
    }
  }
  return result;
}
