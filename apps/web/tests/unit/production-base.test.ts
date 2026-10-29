import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { productionBaseProblems } from '../../src/lib/production-base';

// O build de produção recusa o banco ou a mídia em `localhost` (#193).

describe('productionBaseProblems', () => {
  it('aceita as bases ausentes (o bucket público) e as https reais', () => {
    expect(productionBaseProblems({})).toEqual([]);
    expect(
      productionBaseProblems({
        PUBLIC_MEDIA_BASE_URL: 'https://pub-6921d3c03c0a4b3ba78f8d782cb25163.r2.dev',
        PUBLIC_MEDIA_MANIFEST_BASE: 'https://media.gabi.archive/catalogs',
      })
    ).toEqual([]);
    expect(productionBaseProblems({ PUBLIC_MEDIA_MANIFEST_BASE: '  ' })).toEqual([]);
  });

  it('recusa o mirror da CI local e qualquer loopback', () => {
    for (const value of [
      'http://localhost:4399/catalogs',
      'https://localhost/catalogs',
      'https://media.localhost/catalogs',
      'https://127.0.0.1:4399/catalogs',
      'https://127.1.2.3/catalogs',
      'https://0.0.0.0/catalogs',
      'https://[::1]:4399/catalogs',
      'https://localhost./catalogs',
      'https://media.localhost./catalogs',
      'https://[::ffff:127.0.0.1]/catalogs',
      'https://2130706433/catalogs',
    ]) {
      expect(productionBaseProblems({ PUBLIC_MEDIA_MANIFEST_BASE: value }), value).toHaveLength(1);
      expect(productionBaseProblems({ PUBLIC_MEDIA_BASE_URL: value }), value).toHaveLength(1);
    }
  });

  it('recusa http e o que não é URL', () => {
    expect(productionBaseProblems({ PUBLIC_MEDIA_BASE_URL: 'http://media.gabi.archive' })).toEqual([
      'PUBLIC_MEDIA_BASE_URL precisa ser https em produção: http://media.gabi.archive',
    ]);
    // Usuário e query não vão para o log.
    expect(
      productionBaseProblems({ PUBLIC_MEDIA_MANIFEST_BASE: 'http://u:segredo@x.example/c?t=abc' })
    ).toEqual(['PUBLIC_MEDIA_MANIFEST_BASE precisa ser https em produção: http://x.example']);
    expect(productionBaseProblems({ PUBLIC_MEDIA_MANIFEST_BASE: 'localhost:4399' })).toHaveLength(
      1
    );
    expect(productionBaseProblems({ PUBLIC_MEDIA_MANIFEST_BASE: '/catalogs' })).toHaveLength(1);
  });
});

describe('build de produção', () => {
  it('astro build com CLOUDFLARE_ENV=production e o banco em localhost falha na config', () => {
    // Fora do `dist`. Se a guarda sumir, o build segue inteiro, e o adapter reescreve o
    // `.wrangler/deploy/config.json` para este diretório apagado: o próximo deploy falha fechado.
    const outDir = mkdtempSync(join(tmpdir(), 'gabi-prod-base-'));
    // Sem o `VITEST` e o `NODE_ENV` do vitest: com eles, o `astro.config` tira o adapter e o build
    // não seria o de produção. O binário local, sem o `npx` resolver outro.
    const { VITEST: _vitest, NODE_ENV: _nodeEnv, ...env } = process.env;
    const webRoot = resolve(import.meta.dirname, '../..');
    const astro = resolve(webRoot, '../../node_modules/astro/bin/astro.mjs');
    const run = spawnSync(process.execPath, [astro, 'build', '--outDir', outDir], {
      cwd: webRoot,
      env: {
        ...Object.fromEntries(Object.entries(env).filter(([key]) => !key.startsWith('VITEST_'))),
        CLOUDFLARE_ENV: 'production',
        PUBLIC_MEDIA_MANIFEST_BASE: 'http://localhost:4399/catalogs',
      },
      encoding: 'utf8',
      timeout: 60_000,
    });
    rmSync(outDir, { recursive: true, force: true });
    expect(run.status).not.toBe(0);
    expect(`${run.stdout}${run.stderr}`).toContain('Build de produção recusado (#193)');
  }, 90_000);
});
