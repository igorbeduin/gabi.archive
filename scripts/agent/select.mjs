/**
 * Núcleo puro da escolha da próxima issue do agente autônomo (#102, ADR 012).
 * Mesma entrada, mesma saída: nada de rede nem relógio aqui.
 *
 * Entrada: as issues **abertas** do repositório, cada uma com
 *   { number, labels: string[], subIssues: {number, state}[], blockedBy: {number, state}[] }
 * (`state` em maiúsculas, como o GraphQL devolve: OPEN | CLOSED).
 */

/** P0 > P1 > P2 > P3; sem label `P*` = P2. */
export const PRIORITIES = ['P0', 'P1', 'P2', 'P3'];
const DEFAULT_RANK = 2;

/** Labels que tiram a issue da fila (`docs/agents/triage-labels.md`). */
export const EXCLUDING_LABELS = ['on-hold', 'needs-info', 'agent-blocked'];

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
      .filter((node) => isOpen(node) && byNumber.has(node.number))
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
    if (inCycle.has(number)) {
      skip('ciclo de dependências');
      continue;
    }
    const openChildren = (issue.subIssues ?? []).filter(isOpen).map((node) => node.number);
    if (openChildren.length > 0) {
      skip(`sub-issues abertas: ${openChildren.map((n) => `#${n}`).join(', ')}`);
      continue;
    }
    const openBlockers = (issue.blockedBy ?? []).filter(isOpen).map((node) => node.number);
    if (openBlockers.length > 0) {
      skip(`bloqueada por ${openBlockers.map((n) => `#${n}`).join(', ')}`);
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
      const heir = [...item.downstream].find(
        (n) => priorityRank(byNumber.get(n)?.labels ?? []) === item.effective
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

  return { next: order[0]?.number ?? null, order, skipped, cycles };
}
