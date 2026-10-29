import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { describe, it } from 'node:test';
import {
  bodyDigest,
  isHumanComment,
  listPretriage,
  MAX_PRETRIAGE_PER_RUN,
  needsPretriage,
  pretriageMark,
  triageCandidates,
} from './triage.mjs';

const SLUG = 'igorbeduin/gabi.archive';
const mark = (corpo, sha = 'a22d115') => `<!-- agent-pretriage sha=${sha} corpo=${corpo} -->`;
const c = (id, minute, body, author_association = 'OWNER') => ({
  id,
  created_at: new Date(Date.UTC(2026, 9, 27, 12, minute)).toISOString(),
  body,
  author_association,
});

describe('pré-triagem: marca (#147, formato da trama)', () => {
  it('lê sha e corpo só da primeira linha; a linha -rec não é marca', () => {
    assert.deepEqual(pretriageMark(`${mark('abc')}\n**Em resumo:** …`), {
      sha: 'a22d115',
      corpo: 'abc',
    });
    assert.deepEqual(pretriageMark('<!-- agent-pretriage -->'), { sha: null, corpo: null });
    assert.equal(pretriageMark('<!-- agent-pretriage-rec destino=wontfix prioridade=P3 -->'), null);
    assert.equal(pretriageMark(`citação\n${mark('abc')}`), null);
  });

  it('comentário humano = primeira linha sem marca agent-', () => {
    assert.equal(isHumanComment('Concordo, mas é P1.'), true);
    assert.equal(isHumanComment(`texto\n${mark('x')}`), true);
    assert.equal(isHumanComment(mark('x')), false);
    assert.equal(isHumanComment('<!-- agent-run -->\nrelatório'), false);
  });

  it('corpo = 12 hex do SHA-256 em UTF-8, com \\r\\n normalizado; null = vazio', () => {
    const sha = (text) => createHash('sha256').update(text, 'utf8').digest('hex').slice(0, 12);
    assert.equal(bodyDigest('Fio de urdume — ação'), sha('Fio de urdume — ação'));
    assert.equal(bodyDigest('a\r\nb'), sha('a\nb'));
    assert.equal(bodyDigest(null), sha(''));
    // Valor fixo: a regra da trama (`bodyDigest`) dá o mesmo para o mesmo corpo.
    assert.equal(bodyDigest('a\r\nb'), '7e18f737311b');
    assert.notEqual(bodyDigest('a'), bodyDigest('a '));
  });
});

describe('needsPretriage', () => {
  it('sem marca do dono → pendente; com o corpo atual e nada humano depois → atualizada', () => {
    assert.equal(needsPretriage([], 'abc'), true);
    assert.equal(needsPretriage([c(1, 0, mark('abc'), 'NONE')], 'abc'), true);
    assert.equal(needsPretriage([c(1, 0, 'pergunta'), c(2, 5, mark('abc'))], 'abc'), false);
    assert.equal(
      needsPretriage([c(2, 5, mark('abc')), c(3, 9, '<!-- agent-run -->\nx')], 'abc'),
      false
    );
  });

  it('fica velha com corpo editado, marca sem corpo= ou comentário humano depois', () => {
    assert.equal(needsPretriage([c(2, 5, mark('abc'))], 'def'), true);
    assert.equal(needsPretriage([c(2, 5, '<!-- agent-pretriage sha=1 -->')], 'abc'), true);
    assert.equal(needsPretriage([c(3, 9, 'Na verdade é P1.'), c(2, 5, mark('abc'))], 'abc'), true);
    // Vale a marca mais nova.
    assert.equal(needsPretriage([c(2, 5, mark('old')), c(4, 9, mark('abc'))], 'abc'), false);
  });
});

const node = (number, labels = [], extra = {}) => ({
  number,
  labels,
  subIssues: [],
  blockedBy: [],
  pullRequests: [],
  ...extra,
});

describe('triageCandidates', () => {
  it('needs-triage, ou sem label de fluxo, sub-issue, bloqueio aberto nem PR; mais antiga primeiro', () => {
    const issues = [
      node(9, ['needs-triage', 'bug']),
      node(3, ['feat']),
      node(4, ['ready-for-agent']),
      node(5, ['needs-info']),
      node(6, ['wontfix']),
      node(7, [], { subIssues: [{ number: 8, state: 'OPEN' }] }),
      node(10, [], { blockedBy: [{ number: 1, state: 'OPEN' }] }),
      node(11, [], { blockedBy: [{ number: 1, state: 'CLOSED' }] }),
      node(12, [], { pullRequests: [13] }),
      node(14, ['on-hold']),
    ];
    assert.deepEqual(
      triageCandidates(issues).map((i) => i.number),
      [3, 9, 11]
    );
  });

  it('issues de controle (modo do agente, lote local, #166) não entram, nem com needs-triage', () => {
    const issues = [
      node(20, ['agent-mode']),
      node(21, ['agent-lote']),
      node(22, ['agent-mode', 'needs-triage']),
      node(23, ['feat']),
    ];
    assert.deepEqual(
      triageCandidates(issues).map((i) => i.number),
      [23]
    );
  });
});

describe('listPretriage (agent:pretriage)', () => {
  /** `gh api` simulado, só REST. */
  function fakeApi(issues, details) {
    const calls = [];
    const api = (path) => {
      calls.push(path);
      assert.match(path, /^repos\//, `só REST: ${path}`);
      const route = path.split('?')[0];
      const page = Number(new URLSearchParams(path.split('?')[1]).get('page') ?? 1);
      if (route === `repos/${SLUG}/pulls`) {
        return [];
      }
      if (route === `repos/${SLUG}/issues`) {
        return page === 1 ? issues : [];
      }
      const n = /issues\/(\d+)(\/comments)?$/.exec(route);
      assert.ok(n, `rota inesperada: ${route}`);
      const d = details[n[1]];
      if (n[2]) {
        return page === 1 ? d.comments : [];
      }
      return { title: d.title, body: d.body };
    };
    return { api, calls };
  }
  const rest = (number, labels) => ({
    number,
    state: 'open',
    repository_url: `https://api.github.com/repos/${SLUG}`,
    labels: labels.map((name) => ({ name })),
    sub_issues_summary: { total: 0 },
    issue_dependencies_summary: { total_blocked_by: 0 },
  });

  it('até 3 pendentes com o corpo da marca; pula as atualizadas; só lê, nunca escreve', () => {
    const issues = [1, 2, 3, 4, 5, 6].map((n) => rest(n, ['needs-triage']));
    issues.push(rest(7, ['ready-for-agent']));
    const details = Object.fromEntries(
      [1, 2, 3, 4, 5, 6, 7].map((n) => [n, { title: `t${n}`, body: `corpo ${n}`, comments: [] }])
    );
    details[2].comments = [c(1, 0, mark(bodyDigest('corpo 2')))];
    const { api, calls } = fakeApi(issues, details);
    const list = listPretriage(SLUG, api);
    assert.equal(MAX_PRETRIAGE_PER_RUN, 3);
    assert.deepEqual(list, {
      pending: [1, 3, 4].map((n) => ({
        number: n,
        title: `t${n}`,
        corpo: bodyDigest(`corpo ${n}`),
      })),
      current: [2],
    });
    // Para ao achar 3 pendentes: não lê a 5, a 6 nem a 7 (fora da triagem).
    assert.ok(!calls.some((p) => /issues\/[567]\b/.test(p)), calls.join('\n'));
  });
});
