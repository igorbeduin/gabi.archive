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
 * @returns {{
 *   next: number | null,
 *   order: { number: number, effectivePriority: string, ownPriority: string, unblocks: number, reason: string }[],
 *   skipped: { number: number, reason: string }[],
 *   locked: number[],
 *   cycles: number[][],
 * }}
 */
export function selectNextIssue(issues) {
  const byNumber = new Map(issues.map((issue) => [issue.number, issue]));
  const numbers = [...byNumber.keys()].sort((a, b) => a - b);

  // X depende de Y (Y bloqueia X), só entre abertas.
  const dependsOn = new Map();
  const dependents = new Map();
  for (const issue of issues) {
    const open = (issue.blockedBy ?? [])
      .filter((node) => isOpen(node) && !node.foreign && byNumber.has(node.number))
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
    const skip = (reason) => skipped.push({ number, reason });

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
    const openBlockers = blockerRefs((issue.blockedBy ?? []).filter(isOpen));
    if (openBlockers.length > 0) {
      skip(`bloqueada por ${openBlockers.join(', ')}`);
      continue;
    }

    const own = priorityRank(labels);
    const downstream = transitiveDependents(number, dependents);
    const inherited = [...downstream].map((n) => priorityRank(byNumber.get(n)?.labels ?? []));
    const effective = Math.min(own, ...inherited);
    ranked.push({ number, own, effective, unblocks: downstream.size, downstream });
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
      reason: `${position + 1}º: ${parts.join(', ')}`,
    };
  });

  return { next: order[0]?.number ?? null, order, skipped, locked, cycles };
}
