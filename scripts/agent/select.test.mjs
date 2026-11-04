import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { priorityRank, selectNextIssue } from './select.mjs';

const OPEN = 'OPEN';
const CLOSED = 'CLOSED';

/** Issue aberta da fila do agente, com labels extras e arestas. */
function issue(
  number,
  { labels = [], blockedBy = [], subIssues = [], pullRequests, ready = true } = {}
) {
  return {
    ...(pullRequests ? { pullRequests } : {}),
    number,
    labels: ready ? ['ready-for-agent', ...labels] : labels,
    blockedBy: blockedBy.map(([n, state = OPEN, foreign]) => ({
      number: n,
      state,
      ...(foreign ? { foreign } : {}),
    })),
    subIssues: subIssues.map(([n, state = OPEN]) => ({ number: n, state })),
  };
}

const order = (result) => result.order.map((item) => item.number);

describe('selectNextIssue (#102)', () => {
  it('treats an issue without P* label as P2', () => {
    assert.equal(priorityRank([]), 2);
    assert.equal(priorityRank(['P3', 'P1']), 1);
    const result = selectNextIssue([issue(5, { labels: ['P3'] }), issue(9)]);
    assert.deepEqual(order(result), [9, 5]);
    assert.equal(result.order[0].ownPriority, 'P2');
  });

  it('keeps an issue blocked while any blocker is open; a closed blocker frees it', () => {
    const result = selectNextIssue([
      issue(1),
      issue(2, { blockedBy: [[1]] }),
      issue(3, { blockedBy: [[50, CLOSED]] }),
    ]);
    assert.deepEqual(order(result), [1, 3]);
    assert.deepEqual(result.skipped, [{ number: 2, reason: 'bloqueada por #1' }]);
  });

  it('a blocker with no ready-for-agent label still blocks', () => {
    const result = selectNextIssue([issue(1, { ready: false }), issue(2, { blockedBy: [[1]] })]);
    assert.equal(result.next, null);
    assert.deepEqual(result.skipped, [{ number: 2, reason: 'bloqueada por #1' }]);
  });

  it('inherits the highest priority of everything that depends on it, transitively', () => {
    // #10 (P3) bloqueia #11 (P3), que bloqueia #12 (P0). #20 é P1 solta.
    const result = selectNextIssue([
      issue(10, { labels: ['P3'] }),
      issue(11, { labels: ['P3'], blockedBy: [[10]] }),
      issue(12, { labels: ['P0'], blockedBy: [[11]], ready: false }),
      issue(20, { labels: ['P1'] }),
    ]);
    assert.deepEqual(order(result), [10, 20]);
    assert.equal(result.order[0].effectivePriority, 'P0');
    assert.equal(result.order[0].ownPriority, 'P3');
    assert.equal(result.order[0].unblocks, 2);
    assert.match(result.order[0].reason, /herdada de #12/);
  });

  it('breaks ties by unblocked count, then own priority, then lowest number', () => {
    // Mesma prioridade efetiva (P1, herdada de #9).
    const result = selectNextIssue([
      issue(9, { labels: ['P1'], blockedBy: [[3], [4]], ready: false }),
      issue(8, { labels: ['P2'], blockedBy: [[4]], ready: false }),
      issue(3, { labels: ['P2'] }), // destrava 1 (#9)
      issue(4, { labels: ['P3'] }), // destrava 2 (#9, #8)
      issue(6, { labels: ['P1'] }), // destrava 0, própria P1
      issue(5, { labels: ['P1'] }), // destrava 0, própria P1, número menor
      issue(7, { labels: ['P2'] }), // destrava 0, efetiva P2 → depois
    ]);
    assert.deepEqual(order(result), [4, 3, 5, 6, 7]);
  });

  it('never picks a parent while it has open sub-issues', () => {
    const result = selectNextIssue([
      issue(100, { subIssues: [[101, CLOSED], [102]] }),
      issue(102),
      issue(200, { subIssues: [[201, CLOSED]] }),
    ]);
    assert.deepEqual(order(result), [102, 200]);
    assert.deepEqual(result.skipped, [{ number: 100, reason: 'sub-issues abertas: #102' }]);
  });

  it('drops issues in a dependency cycle and reports the cycle', () => {
    const result = selectNextIssue([
      issue(1, { blockedBy: [[2]] }),
      issue(2, { blockedBy: [[3]] }),
      issue(3, { blockedBy: [[1]] }),
      issue(4),
      issue(5, { blockedBy: [[5]] }),
    ]);
    assert.deepEqual(result.cycles, [[1, 2, 3], [5]]);
    assert.deepEqual(order(result), [4]);
    assert.ok(result.skipped.every((s) => s.reason === 'ciclo de dependências'));
  });

  it('leaves out on-hold, needs-info and agent-blocked issues, and issues not ready for the agent', () => {
    const result = selectNextIssue([
      issue(1, { labels: ['on-hold'] }),
      issue(2, { labels: ['needs-info'] }),
      issue(3, { labels: ['agent-blocked'] }),
      issue(4, { ready: false, labels: ['ready-for-human'] }),
      issue(5),
    ]);
    assert.equal(result.next, 5);
    assert.deepEqual(
      result.skipped.map((s) => s.reason),
      ['label on-hold', 'label needs-info', 'label agent-blocked']
    );
  });

  it('is deterministic: input order does not matter, reasons included', () => {
    const issues = [
      issue(3, { labels: ['P1'] }),
      issue(1, { blockedBy: [[3]] }),
      issue(2, { labels: ['P0'] }),
      // #10 (P3) bloqueia duas P0: o motivo cita a de menor número.
      issue(10, { labels: ['P3'] }),
      issue(13, { labels: ['P0'], blockedBy: [[10]], ready: false }),
      issue(11, { labels: ['P0'], blockedBy: [[10]], ready: false }),
    ];
    const a = selectNextIssue(issues);
    const b = selectNextIssue([...issues].reverse());
    assert.deepEqual(a, b);
    assert.equal(a.next, 10);
    assert.match(a.order[0].reason, /herdada de #11,/);
  });

  it('returns null when nothing is ready', () => {
    assert.deepEqual(selectNextIssue([]), {
      next: null,
      order: [],
      skipped: [],
      locked: [],
      cycles: [],
    });
  });

  it('reports a cycle even when its members are not in the agent queue, and blocks what sits behind it', () => {
    // #1 ↔ #2 em ciclo (fora da fila); #3 depende de #2; #4 é de quem o ciclo depende.
    const result = selectNextIssue([
      issue(1, { ready: false, blockedBy: [[2]] }),
      issue(2, { ready: false, blockedBy: [[1], [4]] }),
      issue(3, { blockedBy: [[2]] }),
      issue(4, { labels: ['P3'] }),
    ]);
    assert.deepEqual(result.cycles, [[1, 2]]);
    assert.deepEqual(result.skipped, [{ number: 3, reason: 'bloqueada por #2' }]);
    // #4 destrava o ciclo e o que vem atrás dele.
    assert.deepEqual(order(result), [4]);
    assert.equal(result.order[0].unblocks, 3);
  });

  it('keeps an issue locked by a running execution (agent-wip) out of the order, in locked', () => {
    const result = selectNextIssue([issue(1, { labels: ['agent-wip', 'P0'] }), issue(2)]);
    assert.equal(result.next, 2);
    assert.deepEqual(result.locked, [1]);
  });

  it('locks an issue that an open PR closes, even without agent-wip (#136)', () => {
    const result = selectNextIssue([
      issue(1, { labels: ['P0'], pullRequests: [7] }),
      issue(2, { labels: ['needs-info'], pullRequests: [8] }),
      issue(3, { labels: ['P1'], pullRequests: [] }),
      issue(4, { labels: ['P3'] }),
    ]);
    assert.deepEqual(order(result), [3, 4]);
    assert.deepEqual(result.locked, [1], 'lista de números, como na trama');
    // A label que tira da fila continua valendo antes da trava.
    assert.deepEqual(result.skipped, [{ number: 2, reason: 'label needs-info' }]);
  });

  it('a blocker from another repository blocks but does not join the local graph', () => {
    const result = selectNextIssue([
      issue(1, { blockedBy: [[2, OPEN, 'outra/org']] }),
      issue(2, { labels: ['P3'] }),
    ]);
    assert.deepEqual(result.skipped, [{ number: 1, reason: 'bloqueada por outra/org#2' }]);
    // O #2 local não herda nada do #1 (a bloqueadora era outra issue #2).
    assert.equal(result.order[0].unblocks, 0);
    assert.equal(result.order[0].effectivePriority, 'P3');
  });

  it('agrupa as bloqueadoras inacessíveis numa contagem, depois das numeradas (#221, trama#155)', () => {
    const inaccessible = { number: 0, state: OPEN, inaccessible: true };
    const blocked = (number, blockedBy) => ({ ...issue(number), blockedBy });
    const result = selectNextIssue([
      blocked(1, [inaccessible, { number: 3, state: OPEN }, inaccessible]),
      blocked(2, [inaccessible, { number: 3, state: OPEN }]),
      blocked(4, [inaccessible]),
      issue(3, { ready: false }),
    ]);
    assert.deepEqual(result.skipped, [
      { number: 1, reason: 'bloqueada por #3, 2 bloqueadoras inacessíveis' },
      { number: 2, reason: 'bloqueada por #3, bloqueadora inacessível' },
      { number: 4, reason: 'bloqueada por bloqueadora inacessível' },
    ]);
  });

  it('agent-delivered (#173): entregue aguardando publicação sai da fila, em locked', () => {
    const result = selectNextIssue([issue(1, { labels: ['agent-delivered', 'P0'] }), issue(2)]);
    assert.deepEqual(result.locked, [1]);
    assert.equal(result.next, 2);
  });
});
