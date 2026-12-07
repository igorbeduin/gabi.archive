import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  annotateLoteDeliveries,
  fetchMode,
  fetchOpenIssues,
  loteGit,
  slugFromRemote,
} from './collect.mjs';
import { closedIssues, selectNextIssue } from './select.mjs';

const SLUG = 'igorbeduin/gabi.archive';
const REPO_URL = `https://api.github.com/repos/${SLUG}`;

const issue = (number, labels = [], { subs = 0, blockers = 0, ...rest } = {}) => ({
  number,
  state: 'open',
  repository_url: REPO_URL,
  labels: labels.map((name) => ({ name })),
  sub_issues_summary: { total: subs },
  issue_dependencies_summary: { total_blocked_by: blockers },
  ...rest,
});

/** `gh api` simulado: só aceita caminhos REST conhecidos e registra as chamadas. */
function fakeApi(routes) {
  const calls = [];
  const api = (path) => {
    calls.push(path);
    assert.match(path, /^repos\//, `só REST: ${path}`);
    const [route, query] = path.split('?');
    const page = Number(new URLSearchParams(query).get('page') ?? 1);
    assert.ok(route in routes, `rota inesperada: ${route}`);
    const all = routes[route];
    return all.slice((page - 1) * 100, page * 100);
  };
  return { api, calls };
}

describe('coleta REST (#124)', () => {
  it('reads owner/repo from ssh, https and proxy remotes', () => {
    assert.equal(slugFromRemote('git@github.com:igorbeduin/gabi.archive.git\n'), SLUG);
    assert.equal(slugFromRemote('https://github.com/igorbeduin/gabi.archive'), SLUG);
    assert.equal(slugFromRemote('https://github.com/igorbeduin/gabi.archive.git'), SLUG);
    assert.equal(slugFromRemote('http://proxy@127.0.0.1:8080/git/igorbeduin/gabi.archive'), SLUG);
  });

  it('paginates issues, drops PRs and fetches relations only when the summary has any', () => {
    const many = Array.from({ length: 120 }, (_, i) => issue(1000 + i, ['needs-triage']));
    const { api, calls } = fakeApi({
      [`repos/${SLUG}/issues`]: [
        issue(10, ['ready-for-agent', 'P1'], { blockers: 1 }),
        issue(11, ['ready-for-agent', 'P0'], { pull_request: { url: 'x' } }),
        issue(12, ['ready-for-agent'], { subs: 2 }),
        issue(13, ['ready-for-agent', 'P2']),
        issue(14, ['ready-for-agent'], { blockers: 1 }),
        ...many,
      ],
      [`repos/${SLUG}/issues/10/dependencies/blocked_by`]: [
        { number: 13, state: 'open', repository_url: REPO_URL },
      ],
      [`repos/${SLUG}/issues/12/sub_issues`]: [
        { number: 20, state: 'closed', repository_url: REPO_URL },
        { number: 21, state: 'open', repository_url: REPO_URL },
      ],
      [`repos/${SLUG}/issues/14/dependencies/blocked_by`]: [
        { number: 5, state: 'open', repository_url: 'https://api.github.com/repos/other/repo' },
      ],
      [`repos/${SLUG}/pulls`]: [],
    });

    const issues = fetchOpenIssues(SLUG, api);

    assert.equal(issues.length, 4 + many.length, 'as duas páginas, sem o PR #11');
    assert.ok(
      calls.some((path) => /[?&]page=2\b/.test(path)),
      'pediu a 2ª página'
    );
    assert.deepEqual(issues.slice(0, 4), [
      {
        number: 10,
        labels: ['ready-for-agent', 'P1'],
        subIssues: [],
        blockedBy: [{ number: 13, state: 'OPEN' }],
        pullRequests: [],
      },
      {
        number: 12,
        labels: ['ready-for-agent'],
        subIssues: [
          { number: 20, state: 'CLOSED' },
          { number: 21, state: 'OPEN' },
        ],
        blockedBy: [],
        pullRequests: [],
      },
      {
        number: 13,
        labels: ['ready-for-agent', 'P2'],
        subIssues: [],
        blockedBy: [],
        pullRequests: [],
      },
      {
        number: 14,
        labels: ['ready-for-agent'],
        subIssues: [],
        blockedBy: [{ number: 5, state: 'OPEN', foreign: 'other/repo' }],
        pullRequests: [],
      },
    ]);
    // Sem resumo positivo, nenhuma chamada extra por issue.
    assert.equal(calls.filter((path) => /\/issues\/1\d{3}\//.test(path)).length, 0);

    // A saída serve ao núcleo: #13 destrava #10 (P1), #12 tem sub-issue aberta, #14 está bloqueada.
    const result = selectNextIssue(issues);
    assert.equal(result.next, 13);
    assert.deepEqual(
      result.skipped.map((s) => s.number),
      [10, 12, 14]
    );
  });

  it('drops an issue repeated across pages (page-number pagination shifts)', () => {
    const page1 = Array.from({ length: 100 }, (_, i) => issue(200 - i));
    // Uma issue nova entrou entre as páginas: a última da 1ª página volta no topo da 2ª.
    const { api } = fakeApi({
      [`repos/${SLUG}/issues`]: [...page1, issue(101), issue(100)],
      [`repos/${SLUG}/pulls`]: [],
    });
    const numbers = fetchOpenIssues(SLUG, api).map((i) => i.number);
    assert.equal(numbers.length, 101);
    assert.equal(new Set(numbers).size, numbers.length);
  });

  it('reads which issues an open PR closes, with the same regex as the routine (#136)', () => {
    assert.deepEqual(closedIssues('Closes #12'), [12]);
    assert.deepEqual(closedIssues('fixes #3, RESOLVES #4 e closes #3'), [3, 4]);
    assert.deepEqual(closedIssues('Relacionada a #5; closes #50abc; closes#6; closes #'), []);
    assert.deepEqual(closedIssues(null), []);
  });

  it('marks issues closed by open PRs (paginated) and locks them in the queue (#136)', () => {
    const otherPrs = Array.from({ length: 100 }, (_, i) => ({
      number: 500 + i,
      body: 'Relacionada a #30',
    }));
    const { api, calls } = fakeApi({
      [`repos/${SLUG}/issues`]: [
        issue(30, ['ready-for-agent', 'P0']),
        issue(31, ['ready-for-agent', 'P1']),
        issue(32, ['ready-for-agent', 'P3']),
        issue(40, ['ready-for-agent'], { pull_request: { url: 'x' } }),
      ],
      [`repos/${SLUG}/pulls`]: [
        ...otherPrs,
        { number: 41, body: 'Por quê…\n\nCloses #31' },
        { number: 40, body: 'Fixes #30' },
        { number: 42, body: null },
      ],
    });

    const issues = fetchOpenIssues(SLUG, api);

    assert.ok(
      calls.some((path) => /^repos\/[^?]+\/pulls\?state=open&per_page=100&page=2$/.test(path)),
      'pediu a 2ª página dos PRs abertos'
    );
    assert.deepEqual(
      issues.map((i) => [i.number, i.pullRequests]),
      [
        [30, [40]],
        [31, [41]],
        [32, []],
      ]
    );
    const result = selectNextIssue(issues);
    assert.equal(result.next, 32, 'a P0 e a P1 têm PR aberto: sobra a P3');
    assert.deepEqual(result.locked, [30, 31]);
  });

  it('agent-delivered (#173): the delivered issue leaves the queue and goes to locked', () => {
    const { api } = fakeApi({
      [`repos/${SLUG}/issues`]: [
        issue(1, ['ready-for-agent', 'agent-delivered', 'P0']),
        issue(2, ['ready-for-agent', 'P3']),
      ],
      [`repos/${SLUG}/pulls`]: [],
    });
    const result = selectNextIssue(fetchOpenIssues(SLUG, api));
    assert.deepEqual(result.locked, [1]);
    assert.equal(result.next, 2);
  });

  it('blocker out of the token reach (#178): summary with 2 and listing with 1 → inaccessible, fail closed', () => {
    const blocked = `repos/${SLUG}/issues/1/dependencies/blocked_by`;
    const { api } = fakeApi({
      [`repos/${SLUG}/issues`]: [
        issue(1, ['ready-for-agent', 'P0'], { blockers: 2 }),
        issue(2, ['P1']),
        issue(3, ['ready-for-agent', 'P3']),
      ],
      [blocked]: [issue(2)],
      [`repos/${SLUG}/pulls`]: [],
    });
    const result = selectNextIssue(fetchOpenIssues(SLUG, api));
    assert.deepEqual(result.skipped, [
      { number: 1, reason: 'bloqueada por #2, bloqueadora inacessível' },
    ]);
    assert.equal(result.next, 3);
  });

  it('inaccessible blocker: null item, missing state, repeated item and a summary out of format', () => {
    const blocked = (n) => `repos/${SLUG}/issues/${n}/dependencies/blocked_by`;
    const closed = (n) => issue(n, [], { state: 'closed' });
    const { api } = fakeApi({
      [`repos/${SLUG}/issues`]: [
        // Item null na listagem: inacessível, mesmo com o resumo batendo.
        issue(10, ['ready-for-agent'], { blockers: 1 }),
        // Estado ausente: bloqueia (só o `closed` explícito libera).
        issue(11, ['ready-for-agent'], { blockers: 1 }),
        // A repetida da paginação não completa a contagem: falta uma, inacessível.
        issue(12, ['ready-for-agent'], { blockers: 2 }),
        // Item malformado (sem repositório): inacessível, sem derrubar a coleta.
        issue(16, ['ready-for-agent'], { blockers: 1 }),
        // A mesma de outro repositório com caixa diferente conta uma vez só: falta uma.
        issue(17, ['ready-for-agent'], { blockers: 2 }),
        // A repetida fechada numa cópia e aberta na outra vale aberta.
        issue(15, ['ready-for-agent'], { blockers: 1 }),
        // Resumo fora do formato: busca e fecha.
        issue(13, ['ready-for-agent'], { blockers: 'dois' }),
        // Fechadas e contagem certa: livre.
        issue(14, ['ready-for-agent', 'P0'], { blockers: 1 }),
      ],
      [blocked(10)]: [null],
      [blocked(11)]: [{ ...closed(20), state: undefined }],
      [blocked(12)]: [closed(21), closed(21)],
      [blocked(13)]: [],
      [blocked(15)]: [closed(23), issue(23)],
      [blocked(16)]: [{ number: 24 }],
      [blocked(17)]: [
        { ...closed(25), repository_url: 'https://api.github.com/repos/Outra/Repo' },
        { ...closed(25), repository_url: 'https://api.github.com/repos/outra/repo' },
      ],
      [blocked(14)]: [closed(22)],
      [`repos/${SLUG}/pulls`]: [],
    });
    const result = selectNextIssue(fetchOpenIssues(SLUG, api));
    assert.deepEqual(result.skipped, [
      { number: 10, reason: 'bloqueada por bloqueadora inacessível' },
      { number: 11, reason: 'bloqueada por #20' },
      { number: 12, reason: 'bloqueada por bloqueadora inacessível' },
      { number: 13, reason: 'bloqueada por bloqueadora inacessível' },
      { number: 15, reason: 'bloqueada por #23' },
      { number: 16, reason: 'bloqueada por bloqueadora inacessível' },
      { number: 17, reason: 'bloqueada por bloqueadora inacessível' },
    ]);
    assert.equal(result.next, 14);
  });

  it('next-issue.mjs does not call GraphQL nor `gh repo view` (403 in the cloud)', () => {
    const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
    const source = ['scripts/agent/next-issue.mjs', 'scripts/agent/collect.mjs']
      .map((path) => readFileSync(join(root, path), 'utf8'))
      .join('\n')
      // Comentários podem explicar por que não usar.
      .replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
    assert.doesNotMatch(source, /graphql/i);
    assert.doesNotMatch(source, /'repo',\s*'view'|repo view/);
  });
});

describe('entrega no lote (#751)', () => {
  const BRANCH = 'lote/2026-12-03';
  const git = { inBranch: (sha) => sha === '329fff6', message: () => 'Closes #722' };
  const comments = [
    { author_association: 'OWNER', body: '<!-- agent-claim: 2026-12-03T05:15:03Z -->' },
    { author_association: 'OWNER', body: '<!-- agent-local-ci: ok sha=329fff6 -->' },
  ];
  const queue = () => [
    { number: 722, labels: ['ready-for-agent', 'agent-delivered'], blockedBy: [] },
    { number: 723, labels: ['ready-for-agent'], blockedBy: [{ number: 722, state: 'OPEN' }] },
    { number: 724, labels: ['ready-for-agent', 'agent-delivered'], blockedBy: [] },
  ];

  it('lê os comentários só das bloqueadoras entregues e marca a do lote', () => {
    const { api, calls } = fakeApi({ [`repos/${SLUG}/issues/722/comments`]: comments });
    const issues = annotateLoteDeliveries(SLUG, api, queue(), BRANCH, git);
    assert.deepEqual(issues[0].lote, { branch: BRANCH, sha: '329fff6' });
    assert.equal(issues[2].lote, undefined, 'a #724 não bloqueia ninguém: nem é lida');
    assert.deepEqual(calls, [`repos/${SLUG}/issues/722/comments?per_page=100&page=1`]);
    const result = selectNextIssue(issues, { mode: 'local', loteBranch: BRANCH });
    assert.deepEqual(
      result.order.map((item) => item.number),
      [723]
    );
  });

  it('falha fechada: branch que não é de lote não lê nada, e erro na leitura mantém o bloqueio', () => {
    const { api, calls } = fakeApi({});
    assert.equal(annotateLoteDeliveries(SLUG, api, queue(), 'main', git)[0].lote, undefined);
    assert.deepEqual(calls, []);
    const failing = () => {
      throw new Error('gh api falhou');
    };
    assert.equal(annotateLoteDeliveries(SLUG, failing, queue(), BRANCH, git)[0].lote, undefined);
  });

  it('lê o modo numa página só, pelo caminho do passo 0 do roteiro', () => {
    const paths = [];
    const api = (path) => {
      paths.push(path);
      return [
        {
          number: 218,
          author_association: 'OWNER',
          body: '<!-- agent-mode: local since=2026-12-03 by=igorbeduin -->',
        },
      ];
    };
    assert.equal(fetchMode(SLUG, api), 'local');
    assert.deepEqual(paths, [
      `repos/${SLUG}/issues?labels=agent-mode&state=open&sort=created&direction=asc&per_page=100`,
    ]);
  });
});

describe('git da entrega no lote (#751)', () => {
  /** Repositório temporário: dois commits na branch de lote e um ref com o nome do sha curto. */
  function repo() {
    const dir = mkdtempSync(join(tmpdir(), 'lote-git-'));
    const run = (args) => {
      try {
        return execFileSync('git', ['-C', dir, ...args], {
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'ignore'],
        });
      } catch {
        return null;
      }
    };
    const commit = (message) =>
      run([
        '-c',
        'user.name=t',
        '-c',
        'user.email=t@t',
        'commit',
        '-q',
        '--allow-empty',
        '-m',
        message,
      ]);
    run(['init', '-q', '-b', 'lote/2026-12-03']);
    commit('feat: outra issue\n\nCloses #1');
    commit('feat: a entregue\n\nCloses #722');
    const head = run(['rev-parse', 'HEAD']).trim();
    const first = run(['rev-parse', 'HEAD~1']).trim();
    return { dir, run, head, first };
  }

  it('resolve o sha da marca, confere a branch e lê a mensagem (uma vez por sha)', () => {
    const { dir, run, head } = repo();
    try {
      const calls = [];
      const git = loteGit('lote/2026-12-03', (args) => {
        calls.push(args[0]);
        return run(args);
      });
      const short = head.slice(0, 7);
      assert.equal(git.inBranch(short), true);
      assert.match(git.message(short), /Closes #722/);
      assert.equal(calls.filter((c) => c === 'rev-parse').length, 1, 'cache por sha');
      assert.equal(git.inBranch('0000000'), false);
      assert.equal(git.message('--help'), null, 'sha fora do formato nem chega ao git');
      assert.equal(loteGit('main', run).inBranch(short), false, 'branch que não é de lote');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('tag ou branch com o nome do sha curto não engana: o commit tem de começar pelo sha', () => {
    for (const kind of ['tag', 'branch']) {
      const { dir, run, head, first } = repo();
      try {
        const short = head.slice(0, 7);
        // O ref `<sha curto da HEAD>` aponta para o outro commit, que não fecha a #722.
        run([kind, short, first]);
        assert.equal(run(['rev-parse', '--verify', '--quiet', `${short}^{commit}`]).trim(), first);
        const git = loteGit('lote/2026-12-03', run);
        assert.equal(git.inBranch(short), false, kind);
        assert.equal(git.message(short), null, kind);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }
  });
});
