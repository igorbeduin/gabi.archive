/**
 * Núcleo puro da escolha da próxima issue do agente autônomo (#102, ADR 012).
 * Mesma entrada, mesma saída: nada de rede nem relógio aqui.
 *
 * Entrada: as issues **abertas** do repositório, cada uma com
 *   { number, labels: string[], subIssues: {number, state}[],
 *     blockedBy: {number, state, foreign?, inaccessible?}[] }
 *   e, opcional, pullRequests: number[] (PRs abertos que a fecham, #136)
 * (`state` em maiúsculas: OPEN | CLOSED; a coleta normaliza o da REST). `foreign`
 * (`owner/repo`) marca uma bloqueadora de outro repositório: ela bloqueia, mas
 * não entra no grafo local (o número dela não é uma issue daqui). Uma bloqueadora
 * `inaccessible` (número 0, aberta) é a que o token não enxerga (#178): também
 * bloqueia e não entra no grafo local.
 *
 * No modo `local` (#751), uma bloqueadora **entregue no lote atual** conta como resolvida: a issue
 * dela traz `lote: { branch, sha }`, posto pela coleta só depois de `loteDelivery` conferir o
 * critério do passo de retomada do roteiro local. Ver `selectNextIssue(issues, context)`.
 */

/** P0 > P1 > P2 > P3; sem label `P*` = P2. */
export const PRIORITIES = ['P0', 'P1', 'P2', 'P3'];
const DEFAULT_RANK = 2;

/** Labels que tiram a issue da fila (`docs/agents/triage-labels.md`). */
export const EXCLUDING_LABELS = ['on-hold', 'needs-info', 'agent-blocked'];

/** Trava de uma execução em andamento: a rotina retoma antes de pedir outra. */
export const LOCK_LABEL = 'agent-wip';

/** Entregue, aguardando publicação (#173, irmã da trama#137): também sai da fila. */
export const DELIVERED_LABEL = 'agent-delivered';

/** Mesma regra do roteiro `/work-next-issue` e da trama: `(?i)\b(closes|fixes|resolves) #N\b`. */
const CLOSING = /\b(?:closes|fixes|resolves) #(\d+)\b/gi;

/** Números das issues que um texto fecha (corpo de PR, #136; mensagem do commit do lote, #751). */
export function closedIssues(body) {
  return [...new Set([...String(body ?? '').matchAll(CLOSING)].map((m) => Number(m[1])))];
}

/** Branch de lote do roteiro local: `lote/AAAA-MM-DD`. Outro nome não é lote (falha fechada). */
export const LOTE_BRANCH = /^lote\/\d{4}-\d{2}-\d{2}$/;

// Cópia da regra do passo 0 do roteiro remoto (`.claude/commands/work-next-issue.md`, o `--jq` do
// comando do modo) e da trama: o `command.test.mjs` confere que a regex e o ranking batem.
export const MODE_LINE = /^<!-- agent-mode: (remote|local|paused)( [a-z]+=[!-~]+)* -->$/;
export const MODE_RANK = { paused: 0, local: 1, remote: 2 };

/**
 * O modo do agente pelas issues `agent-mode` abertas (#166, #188, #195): a mesma regra do comando
 * do passo 0 do roteiro remoto. Só conta a issue do `OWNER` com a primeira linha válida; entre
 * elas vence a mais restritiva (`paused` > `local` > `remote`, empate: menor número). Sem
 * nenhuma válida, `null` (vale `remote`). 100 ou mais issues: erro (leitura talvez incompleta).
 */
export function chooseMode(modeIssues) {
  if (!Array.isArray(modeIssues)) {
    throw new Error('resposta inesperada ao ler as issues de modo');
  }
  if (modeIssues.length >= 100) {
    throw new Error('100 ou mais issues com a label agent-mode: a leitura pode estar incompleta');
  }
  const valid = modeIssues
    .filter((issue) => !issue.pull_request && issue.author_association === 'OWNER')
    .map((issue) => {
      const line = String(issue.body ?? '')
        .replace(/\r\n?/g, '\n')
        .split('\n')[0];
      return { number: issue.number, mode: MODE_LINE.exec(line)?.[1] };
    })
    .filter((issue) => issue.mode)
    .sort((a, b) => MODE_RANK[a.mode] - MODE_RANK[b.mode] || a.number - b.number);
  return valid[0]?.mode ?? null;
}

const CLAIM_MARK = /^<!-- agent-claim: /;
const LOCAL_CI_MARK = /^<!-- agent-local-ci: (\S+) sha=([0-9a-f]{7,40}) -->/;

/**
 * Entregue no lote (#751)? O critério do passo de retomada do roteiro local
 * (`.claude/commands/work-next-issue-local.md`, passo 1.0), mais o `Closes`:
 * - a issue tem `agent-delivered` (o `agent-wip` dos lotes de antes da #173 não conta);
 * - depois do último `<!-- agent-claim:` do `OWNER` (claim de outro autor não conta), a última
 *   marca `<!-- agent-local-ci: … sha=… -->` do `OWNER` é `ok` (uma posterior que não é `ok`
 *   invalida a anterior);
 * - o commit desse sha está na branch de lote (`git.inBranch`);
 * - a mensagem dele fecha a issue (`Closes #N`; com `Refs #N` a entrega é parcial).
 * `comments` na ordem da REST (criação); `git` é `{ inBranch(sha), message(sha) }`, que devolvem
 * `false`/`null` na dúvida. Devolve `{ branch, sha }` ou `null` (continua bloqueando).
 */
export function loteDelivery({ number, labels = [] }, comments, branch, git) {
  if (!LOTE_BRANCH.test(String(branch)) || !labels.includes(DELIVERED_LABEL)) {
    return null;
  }
  const list = Array.isArray(comments) ? comments : [];
  const firstLine = (comment) => String(comment?.body ?? '').split(/\r?\n/)[0];
  const lastClaim = list.findLastIndex(
    (comment) => comment?.author_association === 'OWNER' && CLAIM_MARK.test(firstLine(comment))
  );
  if (lastClaim < 0) {
    return null; // sem claim não é trabalho do agente
  }
  const mark = list
    .slice(lastClaim + 1)
    .filter((comment) => comment?.author_association === 'OWNER')
    .map((comment) => LOCAL_CI_MARK.exec(firstLine(comment)))
    .findLast(Boolean);
  if (mark?.[1] !== 'ok') {
    return null;
  }
  const sha = mark[2];
  if (!git.inBranch(sha)) {
    return null;
  }
  const message = git.message(sha);
  if (typeof message !== 'string' || !closedIssues(message).includes(number)) {
    return null;
  }
  return { branch, sha };
}

const ref = (node) => (node.foreign ? `${node.foreign}#${node.number}` : `#${node.number}`);

/**
 * Referências das bloqueadoras abertas para o motivo do `skipped` (#221, mesmo texto e ordem
 * da trama#155): primeiro as numeradas, na ordem do `blockedBy`; depois as inacessíveis
 * (fora do alcance do token, #178) numa contagem só, sem repetir o termo.
 */
export function blockerRefs(blockers) {
  const refs = blockers.filter((node) => !node.inaccessible).map(ref);
  const inaccessible = blockers.length - refs.length;
  if (inaccessible === 1) {
    refs.push('bloqueadora inacessível');
  } else if (inaccessible > 1) {
    refs.push(`${inaccessible} bloqueadoras inacessíveis`);
  }
  return refs;
}

/** "bloqueadora entregue no lote: #N" (#751), ou nada quando nenhuma foi aceita assim. */
function deliveredNote(numbers, separator) {
  if (numbers.length === 0) {
    return '';
  }
  const label =
    numbers.length === 1 ? 'bloqueadora entregue no lote' : 'bloqueadoras entregues no lote';
  return `${separator}${label}: ${numbers.map((n) => `#${n}`).join(', ')}`;
}

export function priorityRank(labels) {
  const ranks = labels.map((label) => PRIORITIES.indexOf(label)).filter((rank) => rank >= 0);
  return ranks.length > 0 ? Math.min(...ranks) : DEFAULT_RANK;
}

const isOpen = (node) => String(node.state).toUpperCase() === 'OPEN';

/** Componentes fortemente conexos (Tarjan) do grafo "depende de" entre abertas. */
function findCycles(numbers, dependsOn) {
  let index = 0;
  const stack = [];
  const onStack = new Set();
  const indexes = new Map();
  const lowlinks = new Map();
  const cycles = [];

  const connect = (v) => {
    indexes.set(v, index);
    lowlinks.set(v, index);
    index += 1;
    stack.push(v);
    onStack.add(v);
    for (const w of dependsOn.get(v) ?? []) {
      if (!indexes.has(w)) {
        connect(w);
        lowlinks.set(v, Math.min(lowlinks.get(v), lowlinks.get(w)));
      } else if (onStack.has(w)) {
        lowlinks.set(v, Math.min(lowlinks.get(v), indexes.get(w)));
      }
    }
    if (lowlinks.get(v) === indexes.get(v)) {
      const component = [];
      let w;
      do {
        w = stack.pop();
        onStack.delete(w);
        component.push(w);
      } while (w !== v);
      const selfLoop = component.length === 1 && (dependsOn.get(v) ?? []).includes(v);
      if (component.length > 1 || selfLoop) {
        cycles.push(component.sort((a, b) => a - b));
      }
    }
  };

  for (const v of numbers) {
    if (!indexes.has(v)) {
      connect(v);
    }
  }
  return cycles.sort((a, b) => a[0] - b[0]);
}

/** Todas as abertas que dependem de `start`, direta ou transitivamente. */
function transitiveDependents(start, dependents) {
  const seen = new Set();
  const queue = [...(dependents.get(start) ?? [])];
  while (queue.length > 0) {
    const next = queue.shift();
    if (next === start || seen.has(next)) {
      continue;
    }
    seen.add(next);
    queue.push(...(dependents.get(next) ?? []));
  }
  return seen;
}

/**
 * `context` (#751): `{ mode, loteBranch }`. Só com `mode` `local` e uma `loteBranch` de lote,
 * uma bloqueadora aberta deste repositório com `agent-delivered` e `lote.branch` igual à
 * `loteBranch` conta como resolvida; o motivo cita "entregue no lote" e o item ganha
 * `deliveredBlockers`. Sem `context`, ou em outro modo, só a bloqueadora fechada libera.
 *
 * @returns {{
 *   next: number | null,
 *   order: { number: number, effectivePriority: string, ownPriority: string, unblocks: number, reason: string, deliveredBlockers?: number[] }[],
 *   skipped: { number: number, reason: string, deliveredBlockers?: number[] }[],
 *   locked: number[],
 *   cycles: number[][],
 * }}
 */
export function selectNextIssue(issues, context = {}) {
  const byNumber = new Map(issues.map((issue) => [issue.number, issue]));
  const numbers = [...byNumber.keys()].sort((a, b) => a - b);

  const loteOn = context.mode === 'local' && LOTE_BRANCH.test(String(context.loteBranch));
  /**
   * Bloqueadora aberta, mas entregue no lote atual (#751): conta como resolvida. A coleta só põe
   * `lote` depois de conferir tudo; esta segunda checagem (modo, label, branch) existe para os
   * snapshots do `--input`, que chegam sem passar pela coleta.
   */
  const inLote = (node) => {
    if (!loteOn || !isOpen(node) || node.foreign || node.inaccessible) {
      return false;
    }
    const blocker = byNumber.get(node.number);
    return (
      (blocker?.labels ?? []).includes(DELIVERED_LABEL) &&
      blocker?.lote?.branch === context.loteBranch
    );
  };
  const pending = (node) => isOpen(node) && !inLote(node);

  // X depende de Y (Y bloqueia X), só entre abertas que ainda não estão no lote.
  const dependsOn = new Map();
  const dependents = new Map();
  for (const issue of issues) {
    const open = (issue.blockedBy ?? [])
      .filter((node) => pending(node) && !node.foreign && byNumber.has(node.number))
      .map((node) => node.number);
    dependsOn.set(issue.number, open);
    for (const blocker of open) {
      dependents.set(blocker, [...(dependents.get(blocker) ?? []), issue.number]);
    }
  }

  const cycles = findCycles(numbers, dependsOn);
  const inCycle = new Set(cycles.flat());

  const ranked = [];
  const skipped = [];
  const locked = [];
  for (const number of numbers) {
    const issue = byNumber.get(number);
    const labels = issue.labels ?? [];
    const skip = (reason, extra = {}) => skipped.push({ number, reason, ...extra });

    if (!labels.includes('ready-for-agent')) {
      continue; // fora da fila do agente: nem aparece
    }
    const excluded = EXCLUDING_LABELS.find((label) => labels.includes(label));
    if (excluded) {
      skip(`label ${excluded}`);
      continue;
    }
    // Com PR aberto que a fecha, a issue é de quem abriu o PR (#136): sai da fila. Entregue
    // aguardando publicação (agent-delivered, #173) também: o trabalho já está feito.
    if (
      labels.includes(LOCK_LABEL) ||
      labels.includes(DELIVERED_LABEL) ||
      (issue.pullRequests ?? []).length > 0
    ) {
      locked.push(number);
      continue;
    }
    if (inCycle.has(number)) {
      skip('ciclo de dependências');
      continue;
    }
    const openChildren = (issue.subIssues ?? []).filter(isOpen).map((node) => node.number);
    if (openChildren.length > 0) {
      skip(`sub-issues abertas: ${openChildren.map((n) => `#${n}`).join(', ')}`);
      continue;
    }
    const delivered = (issue.blockedBy ?? []).filter(inLote).map((node) => node.number);
    const openBlockers = blockerRefs((issue.blockedBy ?? []).filter(pending));
    if (openBlockers.length > 0) {
      skip(
        `bloqueada por ${openBlockers.join(', ')}${deliveredNote(delivered, '; ')}`,
        delivered.length > 0 ? { deliveredBlockers: delivered } : {}
      );
      continue;
    }

    const own = priorityRank(labels);
    const downstream = transitiveDependents(number, dependents);
    const inherited = [...downstream].map((n) => priorityRank(byNumber.get(n)?.labels ?? []));
    const effective = Math.min(own, ...inherited);
    ranked.push({ number, own, effective, unblocks: downstream.size, downstream, delivered });
  }

  ranked.sort(
    (a, b) =>
      a.effective - b.effective || b.unblocks - a.unblocks || a.own - b.own || a.number - b.number
  );

  const order = ranked.map((item, position) => {
    const parts = [`prioridade efetiva ${PRIORITIES[item.effective]}`];
    if (item.effective < item.own) {
      // Menor número entre os dependentes com essa prioridade: não depende da ordem de entrada.
      const heir = Math.min(
        ...[...item.downstream].filter(
          (n) => priorityRank(byNumber.get(n)?.labels ?? []) === item.effective
        )
      );
      parts.push(`herdada de #${heir}`);
    }
    parts.push(`destrava ${item.unblocks}`, `própria ${PRIORITIES[item.own]}`);
    return {
      number: item.number,
      effectivePriority: PRIORITIES[item.effective],
      ownPriority: PRIORITIES[item.own],
      unblocks: item.unblocks,
      reason: `${position + 1}º: ${parts.join(', ')}${deliveredNote(item.delivered, '; ')}`,
      ...(item.delivered.length > 0 ? { deliveredBlockers: item.delivered } : {}),
    };
  });

  return { next: order[0]?.number ?? null, order, skipped, locked, cycles };
}
