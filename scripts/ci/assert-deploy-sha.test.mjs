import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { isolatedGitEnv } from '../test-support/repo-files.ts';
import { ACCOUNT_ID, AGENT_VARS } from './promote.mjs';

// A trava antes do build do `upload:beta` e do `deploy:emergencia` (`apps/web/scripts/
// assert-deploy-sha.mjs`, #516, #765), rodada de verdade num repositório git temporário, com o
// ambiente do git isolado (sem `GIT_*` herdado nem config global). Nada de build nem de wrangler.

const SCRIPT = new URL('../../apps/web/scripts/assert-deploy-sha.mjs', import.meta.url).pathname;
const WEB_PACKAGE = new URL('../../apps/web/package.json', import.meta.url);

/**
 * O ambiente base: git isolado, sem agente, `PUBLIC_*`, conta nem `GITHUB_ACTIONS` herdados de quem
 * roda o teste (o CI do GitHub define `GITHUB_ACTIONS=true`).
 */
function baseEnv() {
  const env = {
    ...isolatedGitEnv(),
    GIT_AUTHOR_NAME: 'agent',
    GIT_AUTHOR_EMAIL: 'agent@example.com',
    GIT_COMMITTER_NAME: 'agent',
    GIT_COMMITTER_EMAIL: 'agent@example.com',
  };
  for (const name of Object.keys(env)) {
    if (
      AGENT_VARS.includes(name) ||
      name.startsWith('PUBLIC_') ||
      ['CLOUDFLARE_ACCOUNT_ID', 'CF_ACCOUNT_ID', 'GITHUB_ACTIONS'].includes(name)
    ) {
      delete env[name];
    }
  }
  return env;
}

/** Um repositório com `apps/web` commitado e o `.env` ignorado; devolve o sha e um executor. */
function fixture(dir) {
  const env = baseEnv();
  const git = (...args) =>
    spawnSync('git', args, { cwd: dir, env, encoding: 'utf8' }).stdout.trim();
  git('init', '-q');
  mkdirSync(join(dir, 'apps/web'), { recursive: true });
  writeFileSync(join(dir, '.gitignore'), '.env\n.env.production\n');
  writeFileSync(join(dir, 'apps/web/index.mjs'), 'export {};\n');
  writeFileSync(join(dir, 'apps/web/.env.example'), 'PUBLIC_DEBUG=\n');
  git('add', '-A');
  git('commit', '-q', '-m', 'base');
  const sha = git('rev-parse', 'HEAD');
  const run = (extra = {}, args = []) =>
    spawnSync('node', [SCRIPT, ...args], {
      cwd: join(dir, 'apps/web'),
      env: { ...env, DEPLOY_SHA: sha, ...extra },
      encoding: 'utf8',
    });
  return { git, run };
}

function withRepo(body) {
  const dir = mkdtempSync(join(tmpdir(), 'deploy-sha-765-'));
  try {
    body(dir, fixture(dir));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** A conta do módulo, que o envio fora do Actions exige (#836). */
const ACCOUNT = { CLOUDFLARE_ACCOUNT_ID: ACCOUNT_ID };

const refused = (result, pattern) => {
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /^Envio recusado/);
  assert.match(result.stderr, pattern);
};

describe('assert-deploy-sha: só o código do sha, sem nada de fora (#765)', () => {
  it('worktree limpo no sha passa, também o envio ao beta com um agente no ambiente', () => {
    withRepo((_dir, { run }) => {
      assert.equal(run(ACCOUNT).status, 0, run(ACCOUNT).stderr);
      // O `upload:beta` não tem a trava do agente: roda no CI e no caminho 2.3, pelo dono.
      assert.equal(run({ ...ACCOUNT, CLAUDECODE: '1' }).status, 0);
    });
  });

  it('deploy de emergência com um agente no ambiente: para antes do build', () => {
    withRepo((_dir, { run }) => {
      for (const name of AGENT_VARS) {
        refused(run({ [name]: '1' }, ['--emergencia']), /só o dono faz o deploy de emergência/);
      }
      assert.equal(run({ CLOUDFLARE_ACCOUNT_ID: ACCOUNT_ID }, ['--emergencia']).status, 0);
    });
    // O script do `deploy:emergencia` chama a trava com `--emergencia` antes do build.
    const scripts = JSON.parse(readFileSync(WEB_PACKAGE, 'utf8')).scripts;
    assert.match(
      scripts['deploy:emergencia'],
      /^node scripts\/assert-deploy-sha\.mjs --emergencia && npm run build:production && /
    );
    assert.match(scripts['upload:beta'], /^node scripts\/assert-deploy-sha\.mjs && /);
  });

  it('a conta do ambiente é a do módulo; na emergência, obrigatória (#834)', () => {
    withRepo((_dir, { run }) => {
      const other = 'f'.repeat(32);
      // Na emergência, o login do dono vê mais de uma conta: sem a variável, para.
      refused(run({}, ['--emergencia']), new RegExp(`defina CLOUDFLARE_ACCOUNT_ID=${ACCOUNT_ID}`));
      for (const args of [[], ['--emergencia']]) {
        refused(
          run({ CLOUDFLARE_ACCOUNT_ID: other }, args),
          new RegExp(`é ${other}, não ${ACCOUNT_ID}`)
        );
        // Um valor fora do formato nunca aparece na mensagem.
        const pasted = run({ CLOUDFLARE_ACCOUNT_ID: 'segredo-colado-aqui' }, args);
        refused(pasted, /fora do formato de account ID/);
        assert.doesNotMatch(pasted.stderr, /segredo-colado-aqui/);
        // Igual ao módulo segue; com espaço em volta, o wrangler recusaria depois do build: para antes.
        assert.equal(run({ CLOUDFLARE_ACCOUNT_ID: ACCOUNT_ID }, args).status, 0);
        refused(
          run({ CLOUDFLARE_ACCOUNT_ID: ` ${ACCOUNT_ID}\n` }, args),
          /espaço ou quebra de linha/
        );
      }
      // No Actions, o envio ao beta sem a variável segue: ela vem do secret. Vazia é como ausente.
      assert.equal(run({ GITHUB_ACTIONS: 'true' }).status, 0);
      assert.equal(run({ GITHUB_ACTIONS: 'true', CLOUDFLARE_ACCOUNT_ID: '' }).status, 0);
      refused(
        run({ CLOUDFLARE_ACCOUNT_ID: '' }, ['--emergencia']),
        /defina CLOUDFLARE_ACCOUNT_ID=/
      );
      // Só espaço não é ausente para o wrangler, que o recusaria depois do build.
      refused(run({ CLOUDFLARE_ACCOUNT_ID: ' ' }, ['--emergencia']), /fora do formato/);
    });
  });

  it('upload:beta fora do Actions exige a conta do módulo; CF_ACCOUNT_ID de outra conta recusa (#836)', () => {
    withRepo((_dir, { run }) => {
      const missing = new RegExp(`defina CLOUDFLARE_ACCOUNT_ID=${ACCOUNT_ID}: fora do Actions`);
      // Na máquina do dono, sem a variável o wrangler cairia no alias ou na conta do cache.
      refused(run(), missing);
      refused(run({ CLOUDFLARE_ACCOUNT_ID: '' }), missing);
      // Só o `true` exato do Actions dispensa a variável.
      refused(run({ GITHUB_ACTIONS: 'false' }), missing);
      refused(run({ GITHUB_ACTIONS: '1' }), missing);
      assert.equal(run({ GITHUB_ACTIONS: 'true' }).status, 0);

      const other = 'e'.repeat(32);
      // O alias de outra conta recusa em qualquer modo, mesmo com a variável certa (que o venceria).
      for (const extra of [
        {},
        ACCOUNT,
        { GITHUB_ACTIONS: 'true' },
        { GITHUB_ACTIONS: 'true', ...ACCOUNT },
      ]) {
        for (const args of [[], ['--emergencia']]) {
          refused(
            run({ ...extra, CF_ACCOUNT_ID: other }, args),
            new RegExp(`CF_ACCOUNT_ID no ambiente é ${other}, não ${ACCOUNT_ID}`)
          );
        }
      }
      const pasted = run({ ...ACCOUNT, CF_ACCOUNT_ID: 'segredo-colado-aqui' });
      refused(pasted, /CF_ACCOUNT_ID no ambiente é um valor fora do formato de account ID/);
      assert.doesNotMatch(pasted.stderr, /segredo-colado-aqui/);
      // O alias igual ao módulo, ou vazio, não atrapalha.
      assert.equal(run({ ...ACCOUNT, CF_ACCOUNT_ID: ACCOUNT_ID }).status, 0);
      assert.equal(run({ ...ACCOUNT, CF_ACCOUNT_ID: '' }).status, 0);
      // O alias certo não substitui a variável: fora do Actions ela continua obrigatória.
      refused(run({ CF_ACCOUNT_ID: ACCOUNT_ID }), missing);
    });
  });

  it('um .env ignorado em apps/web com PUBLIC_DEBUG=true para o envio', () => {
    withRepo((dir, { run }) => {
      writeFileSync(join(dir, 'apps/web/.env'), 'PUBLIC_DEBUG=true\n');
      refused(run(), /apps\/web tem \.env, fora do git, que o build leria/);
    });
  });

  it('um PUBLIC_* exportado para o envio', () => {
    withRepo((_dir, { run }) => {
      refused(run({ PUBLIC_DEBUG: 'true' }), /PUBLIC_DEBUG no ambiente entraria no build/);
    });
  });

  it('um arquivo não rastreado é visto mesmo com status.showUntrackedFiles=no', () => {
    withRepo((dir, { git, run }) => {
      git('config', 'status.showUntrackedFiles', 'no');
      writeFileSync(join(dir, 'apps/web/novo.mjs'), 'export {};\n');
      refused(run(), /o worktree tem mudanças/);
    });
  });
});
