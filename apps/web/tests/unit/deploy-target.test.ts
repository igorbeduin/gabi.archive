import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CLOUDFLARE_ACCOUNT_ID } from '../../../../packages/catalog/src/cloudflare-account.ts';
import { PRODUCTION_WORKER, productionDistProblem } from '../../scripts/production-dist.mjs';
import { DEFAULT_SITE_ORIGIN } from '../../src/lib/site-origin';

// Só o build de produção chega ao Worker `gabi-archive` (#193).

const webRoot = resolve(import.meta.dirname, '../..');
const repoRoot = resolve(webRoot, '../..');

/** O `wrangler.jsonc` sem as linhas de comentário (não há `//` dentro das strings dele). */
const wrangler = JSON.parse(
  readFileSync(join(webRoot, 'wrangler.jsonc'), 'utf8')
    .split('\n')
    .filter((line) => !/^\s*\/\//.test(line))
    .join('\n')
);

/**
 * Teto dos testes que rodam processos de verdade (`git`, `sh` e o `node` do script, uma dúzia de
 * vezes cada): sozinhos levam 1 a 2 s, mas com a máquina carregada (load average de 10 a 14)
 * passavam dos 5 s padrão do Vitest (7,3 s na #701, #746). Mesmo teto dos CLIs do catálogo (#113).
 */
const CHILD_PROCESS_TIMEOUT = 30_000;

/**
 * Teto de cada processo: o `timeout` do Vitest não interrompe uma chamada síncrona, então o
 * `spawnSync` leva o dele (como no `production-base.test.ts`). Um processo morto sai sem o código
 * esperado e reprova o teste, em vez de travá-lo.
 */
const SPAWN_TIMEOUT = 10_000;

describe('alvo do deploy', () => {
  it('a produção é só o env.production; o topo tem outro nome', () => {
    expect(wrangler.name).not.toBe(PRODUCTION_WORKER);
    // Um deploy por engano não ganha URL pública fora do Access; a produção liga a dela.
    expect(wrangler.workers_dev).toBe(false);
    expect(wrangler.env.production.name).toBe(PRODUCTION_WORKER);
    expect(wrangler.env.production.workers_dev).toBe(true);
    // O que a produção usa está declarado no env, não herdado do topo.
    expect(wrangler.env.production.r2_buckets).toEqual([
      { binding: 'R2_BUCKET', bucket_name: 'gabi-archive-media' },
    ]);
    expect(wrangler.r2_buckets).toBeUndefined();
    expect(wrangler.vars).toBeUndefined();
    expect(wrangler.routes).toBeUndefined();
  });

  it('nenhum script publica a produção sem a trava do sha; o deploy-web.yml (beta) passa pela checagem', () => {
    const web = JSON.parse(readFileSync(join(webRoot, 'package.json'), 'utf8'));
    expect(web.scripts['build:production']).toMatch(/^CLOUDFLARE_ENV=production astro build$/);
    // O `deploy` (wrangler deploy sem o sha) e os atalhos da raiz saíram na virada (#518): a
    // produção só muda pela promoção ou pelo `deploy:emergencia`, que confere o sha.
    expect(web.scripts.deploy).toBeUndefined();
    const root = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8'));
    expect(root.scripts['deploy:web']).toBeUndefined();
    expect(root.scripts['pages:deploy:admin']).toBeUndefined();
    for (const scripts of [web.scripts, root.scripts]) {
      for (const [name, script] of Object.entries(scripts as Record<string, string>)) {
        if (/wrangler deploy\b/.test(script)) {
          // Produção direta: também com a trava do agente (`--emergencia`, #765).
          expect(script, name).toMatch(/^node scripts\/assert-deploy-sha\.mjs --emergencia && /);
        }
      }
    }
    const workflow = readFileSync(join(repoRoot, '.github/workflows/deploy-web.yml'), 'utf8');
    // Desde a virada (#518, ADR 018), o CI só envia ao beta, pelo `upload:beta` (que confere o sha
    // e o dist antes do `wrangler versions upload`), com o sha do push.
    expect(workflow).toMatch(/\n {8}run: npm -w @gabi\/web run upload:beta\n/);
    expect(workflow).toMatch(/\n {10}DEPLOY_SHA: \$\{\{ github\.sha \}\}\n/);
    expect(workflow).not.toMatch(/deploy:web|deploy:emergencia|run deploy\b/);
    // Nenhum passo chama o wrangler direto (o comentário do topo pode citá-lo).
    expect(workflow).not.toMatch(/run:.*wrangler/);
  });

  it('upload:beta e deploy:emergencia passam pela checagem do dist antes do wrangler (#516)', () => {
    const web = JSON.parse(readFileSync(join(webRoot, 'package.json'), 'utf8'));
    const checked = /npm run build:production && node scripts\/assert-production-dist\.mjs && /;
    // O beta é só `versions upload` com o alias: nunca um `wrangler deploy` (ADR 018).
    expect(web.scripts['upload:beta']).toMatch(
      new RegExp(`${checked.source}wrangler versions upload --preview-alias beta --tag `)
    );
    expect(web.scripts['upload:beta']).not.toMatch(/wrangler deploy/);
    expect(web.scripts['deploy:emergencia']).toMatch(
      new RegExp(`${checked.source}wrangler deploy --message "\\$DEPLOY_SHA"$`)
    );
    const root = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8'));
    expect(root.scripts['promote:web']).toBe('node scripts/ci/promote.mjs');
    expect(web.scripts['promote:web']).toBe('node ../../scripts/ci/promote.mjs');
    const admin = JSON.parse(readFileSync(join(repoRoot, 'apps/admin/package.json'), 'utf8'));
    expect(admin.scripts['pages:deploy']).toMatch(/--branch=main$/);
    expect(admin.scripts['pages:deploy:beta']).toBe(
      admin.scripts['pages:deploy'].replace('--branch=main', '--branch=beta')
    );
  });

  it('upload:beta e deploy:emergencia conferem DEPLOY_SHA, worktree e HEAD antes do build (#516)', {
    timeout: CHILD_PROCESS_TIMEOUT,
  }, () => {
    const web = JSON.parse(readFileSync(join(webRoot, 'package.json'), 'utf8'));
    for (const name of ['upload:beta', 'deploy:emergencia']) {
      expect(web.scripts[name]).toMatch(
        /^node scripts\/assert-deploy-sha\.mjs (?:--emergencia )?&& npm run build:production/
      );
    }
    const dir = mkdtempSync(join(tmpdir(), 'gabi-upload-beta-'));
    try {
      // Um repositório git de mentira, com `npm` e `wrangler` falsos que só registram a chamada:
      // nada sai da máquina. Fica em `apps/web` com o módulo da conta em `packages/`, no mesmo
      // caminho relativo do repositório de verdade, porque a trava o importa (#834).
      const repo = join(dir, 'apps/web');
      const bin = join(dir, 'bin');
      const log = join(dir, 'chamadas.log');
      mkdirSync(join(repo, 'scripts'), { recursive: true });
      mkdirSync(join(dir, 'packages/catalog/src'), { recursive: true });
      mkdirSync(bin);
      writeFileSync(
        join(repo, 'scripts/assert-deploy-sha.mjs'),
        readFileSync(join(webRoot, 'scripts/assert-deploy-sha.mjs'))
      );
      writeFileSync(
        join(dir, 'packages/catalog/src/cloudflare-account.ts'),
        readFileSync(join(repoRoot, 'packages/catalog/src/cloudflare-account.ts'))
      );
      writeFileSync(join(repo, 'scripts/assert-production-dist.mjs'), '');
      for (const tool of ['npm', 'wrangler']) {
        writeFileSync(join(bin, tool), `#!/bin/sh\necho "${tool} $*" >> "${log}"\n`, {
          mode: 0o755,
        });
      }
      const git = (...args: string[]) =>
        spawnSync(
          'git',
          ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args],
          { cwd: repo, encoding: 'utf8', timeout: SPAWN_TIMEOUT }
        ).stdout.trim();
      git('init', '-q');
      git('add', '.');
      git('commit', '-q', '-m', 'a');
      const head = git('rev-parse', 'HEAD');
      const run = (name: string, env: Record<string, string>) => {
        rmSync(log, { force: true });
        const result = spawnSync('sh', ['-c', web.scripts[name]], {
          cwd: repo,
          encoding: 'utf8',
          timeout: SPAWN_TIMEOUT,
          env: { PATH: `${bin}:${process.env.PATH}`, ...env },
        });
        let calls: string[] = [];
        try {
          calls = readFileSync(log, 'utf8').trim().split('\n');
        } catch {
          calls = [];
        }
        return { status: result.status, stderr: result.stderr, calls };
      };
      for (const name of ['upload:beta', 'deploy:emergencia']) {
        // Sem sha, sha curto ou sha de outro commit: recusa antes do build, sem chamar nada.
        for (const [env, message] of [
          [{}, 'defina DEPLOY_SHA'],
          [{ DEPLOY_SHA: head.slice(0, 7) }, 'defina DEPLOY_SHA'],
          [{ DEPLOY_SHA: 'f'.repeat(40) }, 'o HEAD é'],
        ] as const) {
          const refused = run(name, env);
          expect(refused.status).not.toBe(0);
          expect(refused.stderr).toContain(message);
          expect(refused.calls).toEqual([]);
        }
      }
      const upload = {
        status: 0,
        calls: [
          'npm run build:production',
          `wrangler versions upload --preview-alias beta --tag ${head.slice(0, 7)} --message ${head}`,
        ],
      };
      expect(
        run('upload:beta', { DEPLOY_SHA: head, CLOUDFLARE_ACCOUNT_ID: CLOUDFLARE_ACCOUNT_ID })
      ).toMatchObject(upload);
      // No Actions, o `deploy-web.yml` define a conta pelo secret: sem ela no ambiente, segue.
      expect(run('upload:beta', { DEPLOY_SHA: head, GITHUB_ACTIONS: 'true' })).toMatchObject(
        upload
      );
      // Fora do Actions (o caminho 2.3 do `/publicar-lote`), sem a conta o wrangler cairia no
      // `CF_ACCOUNT_ID` ou na conta do cache: recusa antes do build (#836). E um `CF_ACCOUNT_ID` de
      // outra conta recusa em qualquer modo.
      const other = '0'.repeat(32);
      for (const [env, message] of [
        [{ DEPLOY_SHA: head }, `defina CLOUDFLARE_ACCOUNT_ID=${CLOUDFLARE_ACCOUNT_ID}`],
        [
          { DEPLOY_SHA: head, GITHUB_ACTIONS: 'true', CF_ACCOUNT_ID: other },
          `CF_ACCOUNT_ID no ambiente é ${other}, não`,
        ],
        [
          { DEPLOY_SHA: head, CLOUDFLARE_ACCOUNT_ID: CLOUDFLARE_ACCOUNT_ID, CF_ACCOUNT_ID: other },
          `CF_ACCOUNT_ID no ambiente é ${other}, não`,
        ],
      ] as const) {
        const refused = run('upload:beta', env);
        expect(refused.status).not.toBe(0);
        expect(refused.stderr).toContain(message);
        expect(refused.calls).toEqual([]);
      }
      // A emergência roda na máquina do dono, com o login em mais de uma conta: sem a conta no
      // ambiente, ou com outra, recusa antes do build (#834).
      for (const [env, message] of [
        [{ DEPLOY_SHA: head }, `defina CLOUDFLARE_ACCOUNT_ID=${CLOUDFLARE_ACCOUNT_ID}`],
        [{ DEPLOY_SHA: head, CLOUDFLARE_ACCOUNT_ID: '0'.repeat(32) }, `é ${'0'.repeat(32)}, não`],
      ] as const) {
        const refused = run('deploy:emergencia', env);
        expect(refused.status).not.toBe(0);
        expect(refused.stderr).toContain(message);
        expect(refused.calls).toEqual([]);
      }
      const wrongBeta = run('upload:beta', { DEPLOY_SHA: head, CLOUDFLARE_ACCOUNT_ID: 'x' });
      expect(wrongBeta.stderr).toContain('fora do formato de account ID');
      expect(wrongBeta.calls).toEqual([]);
      expect(
        run('deploy:emergencia', { DEPLOY_SHA: head, CLOUDFLARE_ACCOUNT_ID: CLOUDFLARE_ACCOUNT_ID })
      ).toMatchObject({
        status: 0,
        calls: ['npm run build:production', `wrangler deploy --message ${head}`],
      });
      // Worktree sujo: o build sairia de código que não é o do sha.
      writeFileSync(join(repo, 'scripts/assert-production-dist.mjs'), '// mudado\n');
      const dirty = run('upload:beta', { DEPLOY_SHA: head });
      expect(dirty.status).not.toBe(0);
      expect(dirty.stderr).toContain('worktree tem mudanças');
      expect(dirty.calls).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('o env.production liga as URLs de versão, que o alias beta usa (#516)', () => {
    expect(wrangler.env.production.preview_urls).toBe(true);
    expect(wrangler.preview_urls).toBeUndefined();
  });

  it('productionDistProblem só aceita o build de produção do Worker gabi-archive', () => {
    expect(
      productionDistProblem({ name: 'gabi-archive', targetEnvironment: 'production' })
    ).toBeNull();
    expect(productionDistProblem({ name: 'gabi-archive-local' })).toMatch(
      /não é o build de produção/
    );
    expect(productionDistProblem({ name: 'outro', targetEnvironment: 'production' })).toMatch(
      /o Worker do dist é outro/
    );
    expect(productionDistProblem(null)).toMatch(/não é o build de produção/);
  });

  it('o script sai com 1 num dist que não é de produção e com 0 no de produção', {
    timeout: CHILD_PROCESS_TIMEOUT,
  }, () => {
    const dir = mkdtempSync(join(tmpdir(), 'gabi-deploy-target-'));
    // O manifesto do Astro no `entry.mjs`, com a origem anunciada (#653).
    const entryWith = (site: string) => `const manifest = {"site":${JSON.stringify(site)}};\n`;
    const run = (config: unknown, entry = entryWith(DEFAULT_SITE_ORIGIN)) => {
      const file = join(dir, 'wrangler.json');
      writeFileSync(file, JSON.stringify(config));
      writeFileSync(join(dir, 'entry.mjs'), entry);
      return spawnSync(
        process.execPath,
        [join(webRoot, 'scripts/assert-production-dist.mjs'), file],
        {
          encoding: 'utf8',
          timeout: SPAWN_TIMEOUT,
        }
      );
    };
    try {
      const local = run({ name: 'gabi-archive-local' });
      expect(local.status).toBe(1);
      expect(local.stderr).toContain('Deploy recusado (#193)');
      const production = {
        name: 'gabi-archive',
        targetEnvironment: 'production',
        main: 'entry.mjs',
      };
      const ok = run(production);
      expect(ok.status).toBe(0);
      expect(ok.stdout).toBe(`Origem anunciada no dist (#653): ${DEFAULT_SITE_ORIGIN}\n`);
      // Um dist que anuncia o beta, uma URL de versão, o admin ou o host antigo não sai (#653).
      for (const site of [
        'https://beta-gabi-archive.s2gabbriela.workers.dev',
        'https://0a1b2c3d-gabi-archive.s2gabbriela.workers.dev',
        'https://beta.s2gabbriela-admin.pages.dev',
        'https://admin.s2gabbriela.com',
        'https://gabi.archive',
      ]) {
        const refused = run(production, entryWith(site));
        expect(refused.status, site).toBe(1);
        expect(refused.stderr, site).toContain(
          'Deploy recusado (#653): a origem anunciada no dist'
        );
      }
      // Uma origem pública diferente do padrão não vale para deploy (#653): só o DEFAULT_SITE_ORIGIN.
      const other = run(production, entryWith('https://gabi-archive.com.br'));
      expect(other.status).toBe(1);
      expect(other.stderr).toContain('não o DEFAULT_SITE_ORIGIN');
      expect(other.stderr).toContain('troca-se o DEFAULT_SITE_ORIGIN');
      // O manifesto com espaço em volta dos dois-pontos também é lido.
      const spaced = run(production, `const manifest = { "site" : "${DEFAULT_SITE_ORIGIN}" };\n`);
      expect(spaced.status).toBe(0);
      expect(spaced.stdout).toContain(DEFAULT_SITE_ORIGIN);
      // Sem a origem no manifesto (ou com duas), falha fechada.
      expect(run(production, 'export {};\n').stderr).toContain('achei 0 origens');
      expect(
        run(production, `${entryWith(DEFAULT_SITE_ORIGIN)}${entryWith('https://outro.com.br')}`)
          .status
      ).toBe(1);
      // Por um caminho com espaço e symlink, o CLI continua checando (não sai com 0 calado).
      const linked = join(dir, 'com espaço');
      mkdirSync(linked);
      symlinkSync(join(webRoot, 'scripts'), join(linked, 'scripts'));
      writeFileSync(join(dir, 'local.json'), JSON.stringify({ name: 'gabi-archive-local' }));
      const viaLink = spawnSync(
        process.execPath,
        [join(linked, 'scripts/assert-production-dist.mjs'), join(dir, 'local.json')],
        { encoding: 'utf8', timeout: SPAWN_TIMEOUT }
      );
      expect(viaLink.status).toBe(1);
      const missing = spawnSync(
        process.execPath,
        [join(webRoot, 'scripts/assert-production-dist.mjs'), join(dir, 'nao-existe.json')],
        { encoding: 'utf8', timeout: SPAWN_TIMEOUT }
      );
      expect(missing.status).toBe(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
