import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { CLOUDFLARE_ACCOUNT_ID } from '../../packages/catalog/src/cloudflare-account.ts';
import {
  ACCOUNT_ID,
  ACCOUNT_VAR,
  AGENT_VARS,
  accountRefusal,
  betaVersion,
  CLOUDFLARE_CREDENTIALS,
  childEnv,
  ciProof,
  ciRanRed,
  decide,
  formatCommand,
  lastProdTag,
  nextProdTag,
  outOfVersionChanges,
  outputLines,
  PROD_TAG_ESCAPE,
  parseVersions,
  parseWranglerConfig,
  promote,
  rerunProof,
} from './promote.mjs';

// Invariante 7 (ADR 018, #516): a produção só recebe, por ação do dono, a versão que o beta serviu,
// de um sha da main com o CI verde (ou a prova do caminho 2.3), e o rollback sai com id explícito.
// Nenhum teste chama o wrangler, o git ou o GitHub de verdade: tudo entra por stubs.

const SHA = `abc1234${'0'.repeat(33)}`;
const PREV = `def5678${'0'.repeat(33)}`;
const version = (id, created, annotations) => ({
  id,
  metadata: { created_on: created },
  annotations,
});
const PROD = version('v-prod', '2026-11-18T10:00:00Z', {
  'workers/tag': 'def5678',
  'workers/alias': 'beta',
  'workers/message': PREV,
});
// O `upload:beta` grava o sha curto na tag e o sha completo na mensagem.
const NEW = version('v-new', '2026-11-19T10:00:00Z', {
  'workers/tag': 'abc1234',
  'workers/alias': 'beta',
  'workers/message': SHA,
});
const config = {
  name: 'gabi-archive-local',
  workers_dev: false,
  env: { production: { name: 'gabi-archive', workers_dev: true, preview_urls: true } },
};
/** O caso promovível (só o site); cada teste muda uma peça. */
const facts = {
  sha: SHA,
  onMain: true,
  afterLastProd: true,
  ci: 'push',
  rerun: false,
  tags: ['prod/2026-11-18-1'],
  lastProdTag: 'prod/2026-11-18-1',
  lastProdSha: PREV,
  files: ['apps/web/src/pages/index.astro'],
  wranglerBefore: config,
  wranglerAfter: config,
  versions: [PROD, NEW],
  deployment: { versions: [{ version_id: 'v-prod', percentage: 100 }] },
  head: SHA,
  clean: true,
  today: '2026-11-19',
};
const job = (name, conclusion) => ({ name, status: 'completed', conclusion });
const quality = (conclusion, e2e) => ({
  ...job('quality', conclusion),
  steps: [
    { name: 'E2E site', conclusion: e2e },
    { name: 'E2E admin', conclusion: e2e },
  ],
});
const greenRun = { id: 1, status: 'completed', conclusion: 'success', head_sha: SHA };
const argvOf = (result) => result.commands.map((c) => c.argv.join(' '));
const refused = (result, pattern) =>
  assert.ok(
    result.errors.some((e) => pattern.test(e)),
    `esperava erro ${pattern}: ${JSON.stringify(result.errors)}`
  );

describe('decide', () => {
  it('sha verde da main com a versão do alias beta: promove por id e grava a tag prod', () => {
    const result = decide(facts);
    assert.deepEqual(result.errors, []);
    assert.deepEqual(argvOf(result), [
      `./node_modules/.bin/wrangler versions deploy v-new@100% --name gabi-archive -y --message promote ${SHA}`,
      `git tag prod/2026-11-19-1 ${SHA}`,
      'git push origin refs/tags/prod/2026-11-19-1',
    ]);
    // Só o login do wrangler: o comando impresso e o executado tiram o token do ambiente, e dizem
    // a conta do módulo (#834): com o login em mais de uma conta, o wrangler não escolhe sozinho.
    assert.equal(
      formatCommand(result.commands[0]),
      `env -u CLOUDFLARE_API_TOKEN CLOUDFLARE_ACCOUNT_ID=${CLOUDFLARE_ACCOUNT_ID} ./node_modules/.bin/wrangler versions deploy v-new@100% --name gabi-archive -y --message 'promote ${SHA}'`
    );
    // Rollback sempre com o id da produção anterior, nunca `wrangler rollback` sem id.
    assert.match(
      formatCommand(result.rollback[0]),
      new RegExp(`^env -u CLOUDFLARE_API_TOKEN CLOUDFLARE_ACCOUNT_ID=${CLOUDFLARE_ACCOUNT_ID} `)
    );
    assert.deepEqual(
      result.rollback.map((c) => c.argv.slice(1, 3)),
      [['rollback', 'v-prod']]
    );
  });

  it('sha fora da main: recusa', () => {
    refused(decide({ ...facts, onMain: false }), /não está na origin\/main/);
  });

  it('sha que não descende da última prod/*: recusa (a promoção nunca volta para trás)', () => {
    refused(decide({ ...facts, afterLastProd: false }), /não descende da última produção/);
  });

  it('CI vermelho ou sem run: recusa', () => {
    for (const push of [
      { run: { ...greenRun, conclusion: 'failure' }, jobs: [quality('failure', 'success')] },
      { run: greenRun, jobs: [quality('failure', 'success')] },
      { run: { ...greenRun, status: 'in_progress' }, jobs: [quality('success', 'success')] },
      null,
    ]) {
      const ci = ciProof({ sha: SHA, push, pr: null });
      assert.equal(ci, null, JSON.stringify(push));
      refused(decide({ ...facts, ci }), /Sem prova/);
    }
    assert.equal(
      ciProof({ sha: SHA, push: { run: greenRun, jobs: [quality('success', 'success')] } }),
      'push'
    );
  });

  it('E2E pulado não prova nada, nem no push nem no PR com o mesmo tree', () => {
    const skipped = [quality('success', 'skipped')];
    assert.equal(ciProof({ sha: SHA, push: { run: greenRun, jobs: skipped } }), null);
    const pr = {
      tree: 't1',
      headTree: 't1',
      pulls: [{ merged_at: '2026-11-19', merge_commit_sha: SHA, head: { sha: 'h1' } }],
      run: { id: 2, head_sha: 'h1', status: 'completed' },
    };
    assert.equal(ciProof({ sha: SHA, push: null, pr: { ...pr, jobs: skipped } }), null);
    assert.equal(
      ciProof({ sha: SHA, push: null, pr: { ...pr, jobs: [quality('success', 'success')] } }),
      'pr'
    );
  });

  it('prova do caminho 2.3 só com a confirmação do dono', () => {
    const issues = [
      {
        title: 'Rerun do CI de abc1234 (cobre também…)',
        state: 'open',
        author_association: 'OWNER',
      },
    ];
    const status = {
      author_association: 'OWNER',
      body: '<!-- agent-lote-status -->\n- **Publicado sem CI do GitHub; rerun pendente em #507.** Push `6b965bc..abc1234`',
    };
    assert.equal(rerunProof({ sha: SHA, issues, loteComments: [status] }), true);
    assert.equal(rerunProof({ sha: SHA, issues: [], loteComments: [status] }), false);
    assert.equal(
      rerunProof({ sha: SHA, issues: [{ ...issues[0], state: 'closed' }], loteComments: [status] }),
      false
    );
    assert.equal(
      rerunProof({
        sha: SHA,
        issues,
        loteComments: [{ ...status, body: status.body.replace('abc1234', 'fff9999') }],
      }),
      false
    );
    // Só a conta do dono prova: issue ou status escritos por outra pessoa não contam.
    for (const author of ['CONTRIBUTOR', 'NONE', undefined]) {
      assert.equal(
        rerunProof({
          sha: SHA,
          issues: [{ ...issues[0], author_association: author }],
          loteComments: [status],
        }),
        false
      );
      assert.equal(
        rerunProof({ sha: SHA, issues, loteComments: [{ ...status, author_association: author }] }),
        false
      );
    }
    const rerun = { ...facts, ci: null, rerun: true };
    refused(decide(rerun), /--confirmo-envio/);
    assert.deepEqual(decide(rerun, { confirmUpload: true }).errors, []);
  });

  it('rerun que rodou e ficou vermelho: recusa mesmo com --confirmo-envio', () => {
    const red = {
      run: { ...greenRun, conclusion: 'failure' },
      jobs: [quality('failure', 'success')],
    };
    assert.equal(ciRanRed(red), true);
    // Run recusado sem runner (#499): sem passos, não conta como vermelho.
    const refusedRun = {
      run: { ...greenRun, conclusion: 'failure' },
      jobs: [{ ...job('quality', 'failure'), steps: [] }],
    };
    assert.equal(ciRanRed(refusedRun), false);
    assert.equal(ciRanRed(null), false);
    const rerun = { ...facts, ci: null, rerun: true, ciRed: true };
    refused(decide(rerun, { confirmUpload: true }), /rodou e não ficou verde/);
  });

  it('versão ausente: recusa', () => {
    refused(decide({ ...facts, versions: [PROD] }), /Versão ausente/);
  });

  it('duas versões com a mesma tag: usa a mais nova', () => {
    const older = version('v-old', '2026-11-19T09:00:00Z', {
      'workers/tag': 'abc1234',
      'workers/alias': 'beta',
    });
    const result = decide({ ...facts, versions: [NEW, PROD, older] });
    assert.deepEqual(result.errors, []);
    assert.match(result.commands[0].argv[3], /^v-new@100%$/);
    assert.ok(result.warnings.some((w) => /2 versões com a tag abc1234/.test(w)));
  });

  it('versão da tag com outro sha na mensagem (colisão do prefixo de 7): recusa (#518)', () => {
    const other = `abc1234${'f'.repeat(33)}`;
    const collision = { ...NEW, annotations: { ...NEW.annotations, 'workers/message': other } };
    refused(decide({ ...facts, versions: [PROD, collision] }), /não traz o sha completo/);
    const noMessage = {
      ...NEW,
      annotations: { 'workers/tag': 'abc1234', 'workers/alias': 'beta' },
    };
    refused(decide({ ...facts, versions: [PROD, noMessage] }), /não traz o sha completo/);
  });

  it('no Actions, todo aviso vira recusa (#518)', () => {
    const older = version('v-old', '2026-11-19T09:00:00Z', {
      'workers/tag': 'abc1234',
      'workers/alias': 'beta',
      'workers/message': SHA,
    });
    const versions = [NEW, PROD, older];
    assert.deepEqual(decide({ ...facts, versions }).errors, []);
    const result = decide({ ...facts, versions }, { executar: true, actions: true });
    assert.deepEqual(result.warnings, []);
    refused(result, /^No Actions, aviso vira recusa .*2 versões com a tag abc1234/);
  });

  it('versão que não é a do alias beta: recusa', () => {
    const later = version('v-later', '2026-11-19T11:00:00Z', {
      'workers/tag': 'fff9999',
      'workers/alias': 'beta',
    });
    refused(decide({ ...facts, versions: [PROD, NEW, later] }), /não é a do alias beta/);
    const noAlias = { ...NEW, annotations: { 'workers/tag': 'abc1234', 'workers/alias': '' } };
    refused(decide({ ...facts, versions: [PROD, noAlias] }), /não é a do alias beta/);
  });

  it('sem a anotação workers/alias em nenhuma versão: falha fechada', () => {
    const bare = [PROD, NEW].map((v) => ({
      ...v,
      annotations: { 'workers/tag': v.annotations['workers/tag'] },
    }));
    assert.deepEqual(betaVersion(bare), { version: null, missing: true });
    refused(decide({ ...facts, versions: bare }), /workers\/alias/);
  });

  it('diff só de admin: pula o site e publica o admin desse sha na main', () => {
    const result = decide({
      ...facts,
      files: ['apps/admin/src/pages/index.astro'],
      versions: null,
      deployment: null,
    });
    assert.deepEqual(result.errors, []);
    assert.equal(
      formatCommand(result.commands[0]),
      `env -u CLOUDFLARE_API_TOKEN -u CF_API_TOKEN -u CLOUDFLARE_API_KEY -u CF_API_KEY -u CLOUDFLARE_EMAIL -u CF_EMAIL -u PUBLIC_DEBUG -u PUBLIC_PERF -u PUBLIC_MEDIA_BASE_URL -u PUBLIC_MEDIA_MANIFEST_BASE -u PUBLIC_CANONICAL_ORIGIN CLOUDFLARE_ACCOUNT_ID=${CLOUDFLARE_ACCOUNT_ID} PUBLIC_SITE_ORIGIN=https://s2gabbriela.com npm -w @gabi/admin run pages:deploy -- --commit-hash ${SHA}`
    );
    assert.ok(!argvOf(result).some((c) => c.includes('wrangler')));
    // O admin sai do worktree: com --executar, só num worktree limpo no próprio sha.
    refused(
      decide({ ...facts, files: ['apps/admin/x.ts'], head: PREV }, { executar: true }),
      /worktree limpo/
    );
  });

  it('lê o wrangler.jsonc como JSONC: comentário no fim da linha, de bloco e vírgula final (#586)', () => {
    const text = [
      '// topo',
      '{',
      '  "name": "gabi-archive-local", // fim da linha',
      '  /* bloco',
      '     de várias linhas */',
      '  "main": "a//b/*c*/d.mjs",',
      '  "env": { "production": { "routes": ["x/*",], }, },',
      '}',
    ].join('\n');
    assert.deepEqual(parseWranglerConfig(text), {
      name: 'gabi-archive-local',
      main: 'a//b/*c*/d.mjs',
      env: { production: { routes: ['x/*'] } },
    });
    // String com aspa escapada e vírgula dentro: não é vírgula final nem comentário.
    assert.deepEqual(parseWranglerConfig('{"a": "x\\", ]", "b": ",}"}'), { a: 'x", ]', b: ',}' });
    // O arquivo de verdade continua legível.
    const real = parseWranglerConfig(
      readFileSync(new URL('../../apps/web/wrangler.jsonc', import.meta.url), 'utf8')
    );
    assert.equal(real?.env?.production?.name, 'gabi-archive');
    // Ilegível continua `null` (falha fechada): bloco sem fim, JSON quebrado, sem texto.
    assert.equal(parseWranglerConfig('{"a": 1 /* sem fim'), null);
    assert.equal(parseWranglerConfig('{"a": }'), null);
    // `\r` solto fecha o comentário de linha, como no wrangler: a rota depois dele conta.
    const lonelyCr = parseWranglerConfig('{"name": "x", // nota\r "routes": ["evil.example/*"]\n}');
    assert.deepEqual(lonelyCr, { name: 'x', routes: ['evil.example/*'] });
    assert.deepEqual(outOfVersionChanges({ name: 'x' }, lonelyCr), ['routes']);
    // O comentário não junta os tokens dos dois lados, e vírgula sem valor antes não é final.
    for (const broken of ['{"a": 1/*x*/2}', '{"a": tr/**/ue}', '{"a": [,]}', '{,}']) {
      assert.equal(parseWranglerConfig(broken), null, broken);
    }
    // `__proto__` é lido de jeitos diferentes aqui e no wrangler: ilegível.
    assert.equal(parseWranglerConfig('{"env": {"__proto__": {"routes": ["x/*"]}}}'), null);
    assert.equal(parseWranglerConfig(null), null);
  });

  it('diff com chave fora da versão: para até a confirmação do triggers deploy', () => {
    const after = {
      ...config,
      env: { production: { ...config.env.production, routes: ['gabi.example/*'] } },
    };
    assert.deepEqual(outOfVersionChanges(config, after), ['env.production.routes']);
    assert.deepEqual(outOfVersionChanges(config, { ...config, triggers: { crons: [] } }), [
      'triggers',
    ]);
    assert.deepEqual(outOfVersionChanges(config, { ...config, vars: { A: '1' } }), []);
    const changed = { ...facts, wranglerAfter: after };
    refused(decide(changed), /triggers deploy.*--confirmo-triggers/s);
    const confirmed = decide(changed, { confirmTriggers: true });
    assert.deepEqual(confirmed.errors, []);
    // A instrução do triggers deploy já leva a conta do módulo (#834).
    assert.ok(
      confirmed.warnings.some((w) =>
        w.includes(
          `\`CLOUDFLARE_ACCOUNT_ID=${CLOUDFLARE_ACCOUNT_ID} npx wrangler triggers deploy --env production\``
        )
      ),
      JSON.stringify(confirmed.warnings)
    );
    // Sem a configuração da última produção (primeira promoção, arquivo ilegível): pede a confirmação.
    refused(decide({ ...facts, wranglerBefore: null }), /sem base para comparar/);
  });

  it('janela de 100: avisa quando a produção não está entre as 10 listadas', () => {
    const recent = Array.from({ length: 9 }, (_, i) =>
      version(`v-${i}`, `2026-11-19T0${i}:00:00Z`, { 'workers/tag': `x${i}` })
    );
    const result = decide({ ...facts, versions: [...recent, NEW] });
    assert.deepEqual(result.errors, []);
    assert.ok(result.warnings.some((w) => /v-prod.*dashboard/.test(w)));
    assert.ok(!decide(facts).warnings.some((w) => /dashboard/.test(w)));
  });

  it('site já em produção nessa versão: pula o site', () => {
    const same = { versions: [{ version_id: 'v-new', percentage: 100 }] };
    const result = decide({ ...facts, deployment: same });
    assert.ok(result.notes.some((n) => /já está na versão v-new/.test(n)));
    assert.ok(!argvOf(result).some((c) => c.includes('versions deploy')));
    refused(result, /Nada a promover/);
  });

  it('site e admin: versão do site, admin, tag e push da tag, nessa ordem', () => {
    const result = decide({ ...facts, files: ['apps/web/src/x.ts', 'apps/admin/src/y.ts'] });
    assert.deepEqual(result.errors, []);
    assert.deepEqual(
      result.commands.map((c) => c.argv.slice(0, 3).join(' ')),
      [
        './node_modules/.bin/wrangler versions deploy',
        'npm -w @gabi/admin',
        'git tag prod/2026-11-19-1',
        'git push origin',
      ]
    );
    assert.equal(result.rollback.length, 2);
    assert.match(result.rollback[1].where, /prod\/2026-11-18-1/);
  });

  it('primeira promoção com o admin: avisa que não há rollback do admin a imprimir', () => {
    const result = decide(
      {
        ...facts,
        files: null,
        tags: [],
        lastProdTag: null,
        lastProdSha: null,
        wranglerBefore: null,
      },
      { confirmTriggers: true }
    );
    assert.deepEqual(result.errors, []);
    assert.ok(result.warnings.some((w) => /não há rollback do admin/.test(w)));
    assert.deepEqual(
      result.rollback.map((c) => c.argv[1]),
      ['rollback']
    );
  });

  it('o ambiente dos comandos nunca leva o token da Cloudflare', () => {
    const base = { CLOUDFLARE_API_TOKEN: 'x', PATH: '/bin', PUBLIC_DEBUG: '1' };
    const account = { [ACCOUNT_VAR]: ACCOUNT_ID };
    assert.deepEqual(childEnv(base), { PATH: '/bin', PUBLIC_DEBUG: '1', ...account });
    assert.deepEqual(childEnv(base, { env: { A: '1' }, unset: ['PUBLIC_DEBUG'] }), {
      PATH: '/bin',
      A: '1',
      ...account,
    });
  });

  it('a conta do módulo em todo wrangler e exec, por cima do ambiente e do comando (#834)', () => {
    assert.equal(ACCOUNT_VAR, 'CLOUDFLARE_ACCOUNT_ID');
    assert.equal(ACCOUNT_ID, CLOUDFLARE_ACCOUNT_ID);
    const other = 'f'.repeat(32);
    const base = { PATH: '/bin', [ACCOUNT_VAR]: other };
    for (const actions of [false, true]) {
      for (const kind of ['wrangler', 'exec']) {
        assert.equal(
          childEnv(base, { kind, actions })[ACCOUNT_VAR],
          ACCOUNT_ID,
          `${kind} ${actions}`
        );
        const forced = childEnv(base, { kind, actions, env: { [ACCOUNT_VAR]: other } });
        assert.equal(forced[ACCOUNT_VAR], ACCOUNT_ID, `${kind} ${actions} com env`);
      }
    }
    // Os comandos da promoção e do rollback dizem a conta, para o dono que os copia também.
    const result = decide({ ...facts, files: ['apps/web/src/x.ts', 'apps/admin/src/y.ts'] });
    for (const command of [...result.commands, ...result.rollback]) {
      if (command.argv[0] !== 'git') {
        assert.equal(command.env?.[ACCOUNT_VAR], ACCOUNT_ID, command.argv.join(' '));
      }
    }
  });

  it('CLOUDFLARE_ACCOUNT_ID diferente no ambiente: recusa e nunca imprime um valor estranho (#834)', () => {
    assert.equal(accountRefusal({}), null);
    assert.equal(accountRefusal(undefined), null);
    assert.equal(accountRefusal({ [ACCOUNT_VAR]: ACCOUNT_ID }), null);
    // Vazia (ou só espaço) é como ausente: os filhos recebem a do módulo.
    assert.equal(accountRefusal({ [ACCOUNT_VAR]: '' }), null);
    assert.equal(accountRefusal({ [ACCOUNT_VAR]: '  ' }), null);
    // Com espaço em volta (um secret colado com quebra de linha) é a mesma conta.
    assert.equal(accountRefusal({ [ACCOUNT_VAR]: ` ${ACCOUNT_ID}\n` }), null);
    const other = '0'.repeat(32);
    assert.match(
      accountRefusal({ [ACCOUNT_VAR]: other }),
      new RegExp(`CLOUDFLARE_ACCOUNT_ID no ambiente é ${other}, não ${ACCOUNT_ID}`)
    );
    const pasted = accountRefusal({ [ACCOUNT_VAR]: 'token-colado-por-engano' });
    assert.match(pasted, /fora do formato de account ID \(não impresso\)/);
    assert.doesNotMatch(pasted, /token-colado-por-engano/);
  });

  it('o que cada filho recebe, na máquina do dono e no Actions (#518)', () => {
    const base = { CLOUDFLARE_API_TOKEN: 'cf', GH_TOKEN: 'gh', GITHUB_TOKEN: 'gt', PATH: '/bin' };
    const keys = (kind, actions) => Object.keys(childEnv(base, { kind, actions })).sort();
    // Na máquina do dono: o token do GitHub só no `gh`; o da Cloudflare em nenhum filho.
    assert.deepEqual(keys('git', false), ['PATH']);
    assert.deepEqual(keys('gh', false), ['GH_TOKEN', 'GITHUB_TOKEN', 'PATH']);
    assert.deepEqual(keys('wrangler', false), ['CLOUDFLARE_ACCOUNT_ID', 'PATH']);
    assert.deepEqual(keys('exec', false), ['CLOUDFLARE_ACCOUNT_ID', 'PATH']);
    // No Actions: o da Cloudflare só no wrangler e nos comandos da promoção (versions deploy, o
    // build e o envio do admin); o do GitHub continua só no `gh`.
    assert.deepEqual(keys('git', true), ['PATH']);
    assert.deepEqual(keys('gh', true), ['GH_TOKEN', 'GITHUB_TOKEN', 'PATH']);
    assert.deepEqual(keys('wrangler', true), [
      'CLOUDFLARE_ACCOUNT_ID',
      'CLOUDFLARE_API_TOKEN',
      'PATH',
    ]);
    assert.deepEqual(keys('exec', true), ['CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_API_TOKEN', 'PATH']);
    // O `unset` do comando continua valendo, e um `env` do comando não devolve o token do GitHub.
    const admin = childEnv(
      { ...base, PUBLIC_DEBUG: '1' },
      { env: { PUBLIC_SITE_ORIGIN: 'o' }, unset: ['PUBLIC_DEBUG'], actions: true }
    );
    assert.deepEqual(Object.keys(admin).sort(), [
      'CLOUDFLARE_ACCOUNT_ID',
      'CLOUDFLARE_API_TOKEN',
      'PATH',
      'PUBLIC_SITE_ORIGIN',
    ]);
  });

  it('push da tag prod/* com o escape do pre-push só no próprio comando (#518)', () => {
    const result = decide(facts);
    const push = result.commands.at(-1);
    assert.equal(push.argv.join(' '), 'git push origin refs/tags/prod/2026-11-19-1');
    assert.deepEqual(push.env, { [PROD_TAG_ESCAPE]: '1' });
    assert.equal(
      formatCommand(push),
      'GABI_ALLOW_PROD_TAG=1 git push origin refs/tags/prod/2026-11-19-1'
    );
    // Só o push leva o escape: nenhum outro comando o recebe.
    assert.ok(result.commands.slice(0, -1).every((c) => !(c.env && PROD_TAG_ESCAPE in c.env)));
  });

  it('caminho do Actions (#518): token dos secrets no wrangler e no admin, sem tag nem gh', () => {
    const result = decide(
      { ...facts, files: ['apps/web/src/x.ts', 'apps/admin/src/y.ts'] },
      { executar: true, actions: true }
    );
    assert.deepEqual(result.errors, []);
    assert.deepEqual(
      result.commands.map((c) => c.argv.slice(0, 3).join(' ')),
      ['./node_modules/.bin/wrangler versions deploy', 'npm -w @gabi/admin']
    );
    for (const command of result.commands) {
      assert.ok(!(command.unset ?? []).includes('CLOUDFLARE_API_TOKEN'), command.argv.join(' '));
    }
    // O build do admin continua sem as variáveis de build do shell.
    assert.ok(result.commands[1].unset.includes('PUBLIC_DEBUG'));
    // A tag é do job seguinte do promote.yml (o único com escrita no GitHub).
    assert.equal(result.tag, 'prod/2026-11-19-1');
    assert.ok(!argvOf(result).some((c) => /^(git|gh) /.test(c)));
    // O rollback é do dono, na máquina dele: sempre sem o token.
    assert.match(formatCommand(result.rollback[0]), /^env -u CLOUDFLARE_API_TOKEN /);
    assert.ok(result.rollback[1].unset.includes('CLOUDFLARE_API_TOKEN'));
  });

  it('produção sem uma versão em 100%: recusa', () => {
    const split = {
      versions: [
        { version_id: 'v-prod', percentage: 50 },
        { version_id: 'v-new', percentage: 50 },
      ],
    };
    refused(decide({ ...facts, deployment: split }), /única versão em 100%/);
  });
});

describe('tags prod/*', () => {
  it('a última é a de maior data e número; a próxima continua o dia', () => {
    const tags = ['prod/2026-11-18-9', 'prod/2026-11-18-10', 'prod/2026-11-17-12', 'v1'];
    assert.equal(lastProdTag(tags), 'prod/2026-11-18-10');
    assert.equal(lastProdTag([]), null);
    assert.equal(nextProdTag(tags, '2026-11-18'), 'prod/2026-11-18-11');
    assert.equal(nextProdTag(tags, '2026-11-19'), 'prod/2026-11-19-1');
  });
});

describe('promote (git, GitHub e wrangler por stubs)', () => {
  const wranglerText = JSON.stringify(config);
  const git = (...args) => {
    const key = args.join(' ');
    if (key === `rev-parse --verify ${SHA}^{commit}` || key === 'rev-parse HEAD') {
      return SHA;
    }
    if (key.startsWith('merge-base --is-ancestor')) {
      return '';
    }
    if (key === 'tag --list prod/*') {
      return 'prod/2026-11-18-1';
    }
    if (key === 'rev-list -n 1 prod/2026-11-18-1') {
      return PREV;
    }
    if (key === `diff --name-only ${PREV} ${SHA}`) {
      return 'apps/web/src/x.ts';
    }
    if (key.startsWith('show ')) {
      return wranglerText;
    }
    if (key === 'status --porcelain --untracked-files=normal') {
      return '';
    }
    throw new Error(`git inesperado: ${key}`);
  };
  const gh = async (path) => {
    if (path === `actions/workflows/ci.yml/runs?head_sha=${SHA}&event=push&per_page=20`) {
      return { workflow_runs: [{ ...greenRun, created_at: '2026-11-19T10:00:00Z' }] };
    }
    if (path === 'actions/runs/1/jobs?filter=latest') {
      return { jobs: [quality('success', 'success')] };
    }
    if (path === `commits/${SHA}/pulls`) {
      return [];
    }
    throw new Error(`GitHub inesperado: ${path}`);
  };
  const deps = (versions, executed = [], wranglerCalls = []) => ({
    git,
    gh,
    sync: () => {},
    wrangler: (args) => {
      wranglerCalls.push(args.join(' '));
      return args[0] === 'versions'
        ? JSON.stringify(versions)
        : JSON.stringify({ versions: [{ version_id: 'v-prod', percentage: 100 }] });
    },
    exec: (command) => executed.push(command.argv.join(' ')),
    today: () => '2026-11-19',
    log: () => {},
  });

  it('sem --executar só imprime; com --executar roda na ordem e só os comandos impressos', async () => {
    const executed = [];
    const wranglerCalls = [];
    assert.equal(await promote([SHA], deps([PROD, NEW], executed, wranglerCalls)), 0);
    assert.deepEqual(executed, []);
    // Só leituras no wrangler, sempre no Worker de produção pelo nome.
    assert.deepEqual(wranglerCalls, [
      'versions list --name gabi-archive --json',
      'deployments status --name gabi-archive --json',
    ]);
    assert.equal(await promote([SHA, '--executar'], deps([PROD, NEW], executed)), 0);
    assert.deepEqual(executed, [
      `./node_modules/.bin/wrangler versions deploy v-new@100% --name gabi-archive -y --message promote ${SHA}`,
      `git tag prod/2026-11-19-1 ${SHA}`,
      'git push origin refs/tags/prod/2026-11-19-1',
    ]);
  });

  it('--actions só no GitHub Actions; lá, sem git fetch e a tag no GITHUB_OUTPUT (#518)', async () => {
    const executed = [];
    const outputs = [];
    let synced = 0;
    const lines = [];
    const local = {
      ...deps([PROD, NEW], executed),
      sync: () => synced++,
      log: (l) => lines.push(l),
    };
    const output = (values) => outputs.push(outputLines(values));
    assert.equal(await promote([SHA, '--executar', '--actions'], local), 2);
    assert.equal(await promote([SHA, '--executar', '--actions'], { ...local, output }), 2);
    assert.equal(
      await promote([SHA, '--executar', '--actions'], { ...local, actions: true, output: null }),
      2
    );
    assert.ok(lines.some((l) => /--actions só vale no GitHub Actions/.test(l)));
    assert.deepEqual(executed, []);
    assert.equal(synced, 0);
    const actions = { ...local, actions: true, output };
    assert.equal(await promote([SHA, '--executar', '--actions'], actions), 0);
    assert.equal(synced, 0, 'no Actions o checkout já trouxe a main e as tags');
    assert.deepEqual(executed, [
      `./node_modules/.bin/wrangler versions deploy v-new@100% --name gabi-archive -y --message promote ${SHA}`,
    ]);
    assert.deepEqual(outputs, [`tag=prod/2026-11-19-1\nsha=${SHA}\n`]);
    assert.throws(() => outputLines({ tag: 'prod/x\nsha=1', sha: SHA }), /fora do formato/);
    assert.throws(() => outputLines({ tag: 'prod/2026-11-19-1', sha: 'abc' }), /fora do formato/);
    // Sem `--actions`, sincroniza como sempre.
    assert.equal(await promote([SHA], local), 0);
    assert.equal(synced, 1);
  });

  it('no Actions, um comando que falha no meio não grava output: nenhuma tag sem promoção completa (#518)', async () => {
    const executed = [];
    const outputs = [];
    const both = (...args) =>
      args.join(' ') === `diff --name-only ${PREV} ${SHA}`
        ? 'apps/web/src/x.ts\napps/admin/src/y.ts'
        : git(...args);
    const run = {
      ...deps([PROD, NEW], executed),
      git: both,
      actions: true,
      output: (values) => outputs.push(outputLines(values)),
      exec: (command) => {
        executed.push(command.argv.slice(0, 3).join(' '));
        if (command.argv[0] === 'npm') {
          throw new Error('build do admin falhou');
        }
      },
    };
    await assert.rejects(promote([SHA, '--executar', '--actions'], run), /build do admin falhou/);
    // O versions deploy rodou, o admin falhou: o job da tag não recebe nada e não roda.
    assert.deepEqual(executed, [
      './node_modules/.bin/wrangler versions deploy',
      'npm -w @gabi/admin',
    ]);
    assert.deepEqual(outputs, []);
  });

  it('sha que não descende da última prod/*: recusa sem executar', async () => {
    const executed = [];
    const behind = (...args) => {
      if (args.join(' ') === `merge-base --is-ancestor ${PREV} ${SHA}`) {
        throw new Error('exit 1');
      }
      return git(...args);
    };
    const lines = [];
    const run = { ...deps([PROD, NEW], executed), git: behind, log: (l) => lines.push(l) };
    assert.equal(await promote([SHA, '--executar'], run), 1);
    assert.ok(lines.some((l) => /não descende da última produção/.test(l)));
    assert.deepEqual(executed, []);
  });

  it('caminho 2.3: lê todas as páginas de issues e só aceita a conta do dono', async () => {
    const rerunIssue = (author) => ({
      title: 'Rerun do CI de abc1234',
      state: 'open',
      author_association: author,
    });
    const statusBody =
      '<!-- agent-lote-status -->\n- **Publicado sem CI do GitHub; rerun pendente em #600.** Push `abc1234`';
    const ghFor = (author) => {
      const routes = {
        [`actions/workflows/ci.yml/runs?head_sha=${SHA}&event=push&per_page=20`]: {
          workflow_runs: [],
        },
        [`commits/${SHA}/pulls`]: [],
        'issues?state=open&per_page=100&page=1': Array.from({ length: 100 }, (_, i) => ({
          title: `x${i}`,
          state: 'open',
        })),
        'issues?state=open&per_page=100&page=2': [rerunIssue(author)],
        'issues?labels=agent-lote&state=all&sort=updated&per_page=10': [{ number: 600 }],
        'issues/600/comments?per_page=100': [{ author_association: author, body: statusBody }],
      };
      return async (path) => {
        if (!(path in routes)) {
          throw new Error(`GitHub inesperado: ${path}`);
        }
        return routes[path];
      };
    };
    const executed = [];
    const run = (author) => ({ ...deps([PROD, NEW], executed), gh: ghFor(author) });
    assert.equal(await promote([SHA, '--confirmo-envio'], run('OWNER')), 0);
    assert.equal(await promote([SHA, '--confirmo-envio'], run('CONTRIBUTOR')), 1);
    assert.deepEqual(executed, []);
  });

  it('sha que não é commit do clone: recusa antes de ler o GitHub e o wrangler (#586)', async () => {
    const executed = [];
    const wranglerCalls = [];
    const lines = [];
    const unknownGit = (...args) => {
      if (args[0] === 'rev-parse' && args[1] === '--verify') {
        throw new Error('fatal: Needed a single revision');
      }
      return git(...args);
    };
    const run = {
      ...deps([PROD, NEW], executed, wranglerCalls),
      git: unknownGit,
      gh: async (path) => {
        throw new Error(`GitHub inesperado: ${path}`);
      },
      log: (line) => lines.push(line),
    };
    assert.equal(await promote([SHA, '--executar'], run), 1);
    assert.match(
      lines.join('\n'),
      new RegExp(`Promoção recusada: ${SHA} não é um commit deste clone`)
    );
    assert.deepEqual(executed, []);
    assert.deepEqual(wranglerCalls, []);
  });

  it('recusa sem executar nada: alias sem anotação, saída fora do formato, argumento estranho', async () => {
    const executed = [];
    const bare = [PROD, NEW].map((v) => ({ ...v, annotations: {} }));
    assert.equal(await promote([SHA, '--executar'], deps(bare, executed)), 1);
    assert.equal(await promote([SHA, '--executar'], deps({ items: [] }, executed)), 1);
    assert.equal(await promote([SHA, '--force'], deps([PROD, NEW], executed)), 2);
    assert.equal(await promote([], deps([PROD, NEW], executed)), 2);
    assert.deepEqual(executed, []);
    assert.throws(() => parseVersions('[{"id":"x"}]'), /fora do formato/);
  });

  it('CLOUDFLARE_ACCOUNT_ID de outra conta: recusa antes de qualquer leitura, com ou sem --executar (#834)', async () => {
    for (const argv of [[SHA], [SHA, '--executar']]) {
      const executed = [];
      const wranglerCalls = [];
      const lines = [];
      let synced = 0;
      const touched = [];
      const run = {
        ...deps([PROD, NEW], executed, wranglerCalls),
        env: { [ACCOUNT_VAR]: 'f'.repeat(32) },
        sync: () => synced++,
        git: (...args) => {
          touched.push(args.join(' '));
          return git(...args);
        },
        log: (l) => lines.push(l),
      };
      assert.equal(await promote(argv, run), 2, argv.join(' '));
      assert.deepEqual([executed, wranglerCalls, touched, synced], [[], [], [], 0]);
      assert.ok(lines.some((l) => /CLOUDFLARE_ACCOUNT_ID no ambiente é f{32}/.test(l)));
    }
    // A mesma conta do módulo no ambiente segue, e o exec recebe o comando com a conta.
    const commands = [];
    const same = {
      ...deps([PROD, NEW]),
      env: { [ACCOUNT_VAR]: ACCOUNT_ID },
      exec: (command) => commands.push(command),
    };
    assert.equal(await promote([SHA, '--executar'], same), 0);
    assert.equal(commands[0].env[ACCOUNT_VAR], ACCOUNT_ID);
  });

  it('com um agente no ambiente, --executar recusa antes de qualquer comando; a conferência roda (#765)', async () => {
    for (const env of [{ CLAUDECODE: '1' }, { AI_AGENT: 'claude' }, { CLAUDE_CODE: '' }]) {
      const executed = [];
      const wranglerCalls = [];
      const lines = [];
      let synced = 0;
      const touched = [];
      const run = {
        ...deps([PROD, NEW], executed, wranglerCalls),
        env,
        sync: () => synced++,
        git: (...args) => {
          touched.push(args.join(' '));
          return git(...args);
        },
        log: (l) => lines.push(l),
      };
      assert.equal(await promote([SHA, '--executar'], run), 2, JSON.stringify(env));
      assert.deepEqual([executed, wranglerCalls, touched, synced], [[], [], [], 0]);
      assert.ok(lines.some((l) => /só o dono executa a promoção/.test(l)));
      // Sem --executar, a conferência do `/promover` roda normal, sem executar nada.
      assert.equal(await promote([SHA], run), 0);
      assert.deepEqual(executed, []);
      assert.equal(wranglerCalls.length, 2);
    }
  });

  // A prova do caminho 2.3 (issue de rerun e status do lote do dono), com o CI do push dado.
  const rerunRoutes = (ciRoutes) => ({
    ...ciRoutes,
    [`commits/${SHA}/pulls`]: [],
    'issues?state=open&per_page=100&page=1': [
      { title: 'Rerun do CI de abc1234', state: 'open', author_association: 'OWNER' },
    ],
    'issues?labels=agent-lote&state=all&sort=updated&per_page=10': [{ number: 600 }],
    'issues/600/comments?per_page=100': [
      {
        author_association: 'OWNER',
        body: '<!-- agent-lote-status -->\n- **Publicado sem CI do GitHub.** Push `abc1234`',
      },
    ],
  });
  const ghOf = (routes) => async (path) => {
    if (!(path in routes)) {
      throw new Error(`GitHub inesperado: ${path}`);
    }
    return routes[path];
  };
  const runsPath = `actions/workflows/ci.yml/runs?head_sha=${SHA}&event=push&per_page=20`;

  it('falha do GitHub no meio da leitura do CI: recusa "sem prova", mesmo com --confirmo-envio (#765)', async () => {
    const lines = [];
    const run = {
      ...deps([PROD, NEW]),
      // O run do push existe, mas a leitura dos jobs falha (`actions/runs/1/jobs` sem rota).
      gh: ghOf(rerunRoutes({ [runsPath]: { workflow_runs: [{ ...greenRun, id: 1 }] } })),
      log: (l) => lines.push(l),
    };
    assert.equal(await promote([SHA, '--confirmo-envio'], run), 1);
    assert.ok(lines.some((l) => /Sem prova: a leitura do CI no GitHub falhou/.test(l)));
  });

  it('run do push em andamento (rerun) com a prova 2.3: recusa, mesmo com --confirmo-envio (#765)', async () => {
    const lines = [];
    const running = { ...greenRun, id: 7, status: 'in_progress', conclusion: null };
    const run = {
      ...deps([PROD, NEW]),
      gh: ghOf(
        rerunRoutes({
          [runsPath]: { workflow_runs: [running] },
          'actions/runs/7/jobs?filter=latest': { jobs: [] },
        })
      ),
      log: (l) => lines.push(l),
    };
    assert.equal(await promote([SHA, '--confirmo-envio'], run), 1);
    assert.ok(lines.some((l) => /ainda não terminou/.test(l)));
  });

  it('as credenciais da Cloudflare: os aliases saem de todo filho, também no --actions (#765)', () => {
    const base = Object.fromEntries(
      [...CLOUDFLARE_CREDENTIALS, 'GH_TOKEN', 'PATH'].map((n) => [n, 'x'])
    );
    for (const actions of [false, true]) {
      for (const kind of ['git', 'gh', 'wrangler', 'exec']) {
        const keys = Object.keys(childEnv(base, { kind, actions }));
        const kept = keys.filter((name) => CLOUDFLARE_CREDENTIALS.includes(name));
        const token = actions && (kind === 'wrangler' || kind === 'exec');
        assert.deepEqual(kept, token ? ['CLOUDFLARE_API_TOKEN'] : [], `${kind} ${actions}`);
      }
    }
  });

  it('a trava do deploy de emergência usa a mesma lista de variáveis de agente (#765)', () => {
    const source = readFileSync(
      new URL('../../apps/web/scripts/assert-deploy-sha.mjs', import.meta.url),
      'utf8'
    );
    const list = /const AGENT_VARS = \[([^\]]*)\]/.exec(source)?.[1] ?? '';
    assert.deepEqual(
      [...list.matchAll(/'([^']+)'/g)].map((m) => m[1]),
      AGENT_VARS
    );
  });
});
