import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { rumConfig } from '../../src/lib/rum';

// O RUM ligado em produção (#296, ADR 015): os dois bindings e as duas vars no `env.production`.

const webRoot = resolve(import.meta.dirname, '../..');

/** O `wrangler.jsonc` sem as linhas de comentário (não há `//` dentro das strings dele). */
const wrangler = JSON.parse(
  readFileSync(join(webRoot, 'wrangler.jsonc'), 'utf8')
    .split('\n')
    .filter((line) => !/^\s*\/\//.test(line))
    .join('\n')
);
const production = wrangler.env.production;

describe('RUM no env.production do wrangler.jsonc', () => {
  it('grava no dataset gabi_rum, ao lado do GABI_BACKEND', () => {
    expect(production.analytics_engine_datasets).toEqual([
      { binding: 'GABI_BACKEND', dataset: 'gabi_backend' },
      { binding: 'GABI_RUM', dataset: 'gabi_rum' },
    ]);
  });

  it('limita os beacons por IP com o RUM_LIMITER, 20 por 60 s', () => {
    expect(production.ratelimits).toHaveLength(1);
    const [limiter] = production.ratelimits;
    expect(limiter.name).toBe('RUM_LIMITER');
    // Inteiro positivo em string, único na conta (ADR 015).
    expect(limiter.namespace_id).toMatch(/^[1-9]\d*$/);
    expect(limiter.simple).toEqual({ limit: 20, period: 60 });
  });

  it('liga o RUM com 10% de amostragem', () => {
    expect(production.vars).toEqual({ RUM_ENABLED: 'true', RUM_SAMPLE: '0.1' });
    expect(rumConfig(production.vars)).toMatchObject({
      enabled: true,
      sample: 0.1,
      allowNoLimit: false,
    });
  });

  it('o topo (E2E, preview) continua sem o RUM ligado', () => {
    expect(wrangler.vars).toBeUndefined();
    expect(wrangler.ratelimits).toBeUndefined();
    expect(wrangler.analytics_engine_datasets).toBeUndefined();
  });
});
