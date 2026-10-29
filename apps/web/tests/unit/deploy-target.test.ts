import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PRODUCTION_WORKER, productionDistProblem } from '../../scripts/production-dist.mjs';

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

  it('o npm run deploy e o deploy-web.yml passam pelo build de produção e pela checagem', () => {
    const web = JSON.parse(readFileSync(join(webRoot, 'package.json'), 'utf8'));
    expect(web.scripts['build:production']).toMatch(/^CLOUDFLARE_ENV=production astro build$/);
    expect(web.scripts.deploy).toBe(
      'npm run build:production && node scripts/assert-production-dist.mjs && wrangler deploy'
    );
    const root = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8'));
    expect(root.scripts['deploy:web']).toBe('npm run deploy -w @gabi/web');
    const workflow = readFileSync(join(repoRoot, '.github/workflows/deploy-web.yml'), 'utf8');
    expect(workflow).toMatch(/- run: npm run deploy:web\n/);
    // Nenhum passo chama o wrangler direto (o comentário do topo pode citá-lo).
    expect(workflow).not.toMatch(/run:.*wrangler/);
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

  it('o script sai com 1 num dist que não é de produção e com 0 no de produção', () => {
    const dir = mkdtempSync(join(tmpdir(), 'gabi-deploy-target-'));
    const run = (config: unknown) => {
      const file = join(dir, 'wrangler.json');
      writeFileSync(file, JSON.stringify(config));
      return spawnSync(
        process.execPath,
        [join(webRoot, 'scripts/assert-production-dist.mjs'), file],
        {
          encoding: 'utf8',
        }
      );
    };
    try {
      const local = run({ name: 'gabi-archive-local' });
      expect(local.status).toBe(1);
      expect(local.stderr).toContain('Deploy recusado (#193)');
      expect(run({ name: 'gabi-archive', targetEnvironment: 'production' }).status).toBe(0);
      // Por um caminho com espaço e symlink, o CLI continua checando (não sai com 0 calado).
      const linked = join(dir, 'com espaço');
      mkdirSync(linked);
      symlinkSync(join(webRoot, 'scripts'), join(linked, 'scripts'));
      writeFileSync(join(dir, 'local.json'), JSON.stringify({ name: 'gabi-archive-local' }));
      const viaLink = spawnSync(
        process.execPath,
        [join(linked, 'scripts/assert-production-dist.mjs'), join(dir, 'local.json')],
        { encoding: 'utf8' }
      );
      expect(viaLink.status).toBe(1);
      const missing = spawnSync(
        process.execPath,
        [join(webRoot, 'scripts/assert-production-dist.mjs'), join(dir, 'nao-existe.json')],
        { encoding: 'utf8' }
      );
      expect(missing.status).toBe(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
