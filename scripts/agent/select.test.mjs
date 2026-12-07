import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { chooseMode, loteDelivery, priorityRank, selectNextIssue } from './select.mjs';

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

describe('bloqueadora entregue no lote, no modo local (#751)', () => {
  const BRANCH = 'lote/2026-12-03';
  const LOCAL = { mode: 'local', loteBranch: BRANCH };
  const claim = { author_association: 'OWNER', body: '<!-- agent-claim: 2026-12-03T05:15:03Z -->' };
  const ci = (sha, author = 'OWNER', status = 'ok') => ({
    author_association: author,
    body: `<!-- agent-local-ci: ${status} sha=${sha} -->\n\nnpm ci: 0`,
  });
  /** Git simulado: commits na branch de lote com a mensagem de cada um. */
  const fakeGit = (commits) => ({
    inBranch: (sha) => sha in commits,
    message: (sha) => commits[sha] ?? null,
  });
  const GIT = fakeGit({
    '329fff6': 'feat(web): rolagem contínua\n\nCloses #722\n',
    e0b567a: 'fix(nav): parte do caso\n\nRefs #704\n',
  });

  /** A fila real de 05/12: #723 e #725 dependem da #722 (Closes), #730 da #704 (Refs). */
  function queue({ comments722 = [claim, ci('329fff6')], git = GIT } = {}) {
    const issues = [
      issue(722, { labels: ['P1', 'agent-delivered'] }),
      issue(704, { labels: ['P1', 'agent-delivered'] }),
      issue(723, { blockedBy: [[722]] }),
      issue(725, { blockedBy: [[722]] }),
      issue(730, { blockedBy: [[704]] }),
    ];
    const comments = { 722: comments722, 704: [claim, ci('e0b567a')] };
    for (const item of issues) {
      const lote = loteDelivery(item, comments[item.number] ?? [], BRANCH, git);
      if (lote) {
        item.lote = lote;
      }
    }
    return issues;
  }

  it('libera a bloqueadora entregue no lote com Closes, e o motivo diz por quê', () => {
    const result = selectNextIssue(queue(), LOCAL);
    assert.deepEqual(order(result), [723, 725]);
    assert.equal(
      result.order[0].reason,
      '1º: prioridade efetiva P2, destrava 0, própria P2; bloqueadora entregue no lote: #722'
    );
    assert.deepEqual(result.order[1].deliveredBlockers, [722]);
    assert.deepEqual(result.locked, [704, 722]);
  });

  it('com Refs (entrega parcial) a bloqueadora continua bloqueando', () => {
    const result = selectNextIssue(queue(), LOCAL);
    assert.deepEqual(result.skipped, [{ number: 730, reason: 'bloqueada por #704' }]);
  });

  it('cita a bloqueadora aceita no lote quando outra ainda bloqueia', () => {
    const issues = [...queue(), issue(731, { blockedBy: [[722], [704]] })];
    const skipped = selectNextIssue(issues, LOCAL).skipped.find((s) => s.number === 731);
    assert.deepEqual(skipped, {
      number: 731,
      reason: 'bloqueada por #704; bloqueadora entregue no lote: #722',
      deliveredBlockers: [722],
    });
  });

  it('marca agent-local-ci de outro autor não libera', () => {
    const result = selectNextIssue(
      queue({ comments722: [claim, ci('329fff6', 'CONTRIBUTOR')] }),
      LOCAL
    );
    assert.deepEqual(order(result), []);
    assert.equal(result.skipped[0].reason, 'bloqueada por #722');
  });

  it('claim de outro autor depois da marca ok não conta: continua liberando', () => {
    const foreignClaim = { ...claim, author_association: 'CONTRIBUTOR' };
    const result = selectNextIssue(
      queue({ comments722: [claim, ci('329fff6'), foreignClaim] }),
      LOCAL
    );
    assert.deepEqual(order(result), [723, 725]);
  });

  it('marca anterior ao último claim não libera', () => {
    const result = selectNextIssue(queue({ comments722: [claim, ci('329fff6'), claim] }), LOCAL);
    assert.deepEqual(order(result), []);
  });

  it('marca sem claim, ou com CI local que não é ok, não libera', () => {
    assert.deepEqual(order(selectNextIssue(queue({ comments722: [ci('329fff6')] }), LOCAL)), []);
    const failed = [claim, ci('329fff6'), ci('329fff6', 'OWNER', 'fail')];
    assert.deepEqual(order(selectNextIssue(queue({ comments722: failed }), LOCAL)), []);
  });

  it('sha fora da branch de lote não libera', () => {
    const git = fakeGit({ e0b567a: 'Refs #704' }); // o 329fff6 não está na branch
    assert.deepEqual(order(selectNextIssue(queue({ git }), LOCAL)), []);
  });

  it('modo remote (ou sem modo, ou branch que não é de lote) não libera', () => {
    for (const context of [
      { mode: 'remote', loteBranch: BRANCH },
      { mode: 'paused', loteBranch: BRANCH },
      {},
      { mode: 'local', loteBranch: 'main' },
      { mode: 'local', loteBranch: 'lote/2026-12-04' }, // outro lote
    ]) {
      const result = selectNextIssue(queue(), context);
      assert.deepEqual(order(result), [], JSON.stringify(context));
      assert.deepEqual(result.skipped, [
        { number: 723, reason: 'bloqueada por #722' },
        { number: 725, reason: 'bloqueada por #722' },
        { number: 730, reason: 'bloqueada por #704' },
      ]);
    }
  });

  it('sem agent-delivered (só o agent-wip de antes da #173), a bloqueadora continua bloqueando', () => {
    const issues = queue();
    issues[0].labels = [
      ...issues[0].labels.filter((label) => label !== 'agent-delivered'),
      'agent-wip',
    ];
    assert.equal(loteDelivery(issues[0], [claim, ci('329fff6')], BRANCH, GIT), null);
    assert.deepEqual(order(selectNextIssue(issues, LOCAL)), []);
  });

  it('lê o modo pela mesma regra do passo 0 do roteiro (#166, #188, #195)', () => {
    const mode = (number, body, author = 'OWNER') => ({ number, body, author_association: author });
    const mark = (m) => `<!-- agent-mode: ${m} since=2026-12-03 by=igorbeduin -->`;
    assert.equal(chooseMode([]), null);
    assert.equal(chooseMode([mode(218, mark('local'))]), 'local');
    assert.equal(chooseMode([mode(1, mark('local'), 'CONTRIBUTOR')]), null);
    assert.equal(chooseMode([mode(1, 'local'), mode(2, mark('remote'))]), 'remote');
    assert.equal(chooseMode([mode(1, mark('remote')), mode(2, mark('paused'))]), 'paused');
    assert.throws(() => chooseMode(Array.from({ length: 100 }, (_, i) => mode(i, mark('local')))));
  });
});
