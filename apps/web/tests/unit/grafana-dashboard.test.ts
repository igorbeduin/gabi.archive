import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { type R2Stats, requestPoint } from '../../src/lib/metrics';
import { type RumEvent, rumPoint } from '../../src/lib/rum';

// Painel do Grafana como código (#162): `observability/grafana/gabi.json` consulta só os datasets
// do ADR 015, cada consulta filtra um evento do esquema e só lê as colunas que esse evento grava
// (contadas no próprio `requestPoint`/`rumPoint`), toda contagem e percentil dos eventos amostrados
// levam o peso do gabi, e nada de conta ou token no JSON. As consultas do evento `admin` têm as
// colunas conferidas no admin (`apps/admin/tests/unit/grafana-dashboard.test.ts`): o site não
// importa o admin.

const repoRoot = resolve(import.meta.dirname, '../../../..');
const RAW = readFileSync(resolve(repoRoot, 'observability/grafana/gabi.json'), 'utf8');
const README = readFileSync(resolve(repoRoot, 'observability/README.md'), 'utf8');
const PLUGIN = 'vertamedia-clickhouse-datasource';
/**
 * A variável de template `datasource` do painel, como o Grafana a escreve. Montada em partes
 * porque o Biome (`noTemplateCurlyInString`) acusa `${...}` dentro de string comum.
 */
const DS_VAR = ['$', '{datasource}'].join('');

interface Target {
  query: string;
  format: string;
  datasource: { type: string; uid: string };
}
interface Panel {
  id: number;
  type: string;
  title: string;
  datasource?: { type: string; uid: string };
  targets?: Target[];
}
const dashboard = JSON.parse(RAW) as {
  id: unknown;
  uid: string;
  schemaVersion: number;
  refresh: string;
  templating: { list: { name: string; type: string; query: string }[] };
  links: { url: string }[];
  panels: Panel[];
};

const ZERO: R2Stats = { reads: 0, bytes: 0, ms: 0, indexMs: 0 };
const RUM_SAMPLES: RumEvent[] = [
  { t: 'vital', page: 'home', name: 'LCP', value: 1, rating: 'good', nav: 'navigate' },
  { t: 'media', page: 'home', kind: 'image', count: 1, maxMs: 1, totalMs: 1, bytes: 0 },
  { t: 'longtask', page: 'home', count: 1, totalMs: 1, maxMs: 1 },
  { t: 'idle', page: 'home', windowMs: 1, frames: 0, framesMs: 0, longtasks: 0, animations: 0 },
  { t: 'error', page: 'home', message: 'x', file: 'inline', count: 1 },
];

interface Schema {
  blobs: number;
  doubles: number;
  /** O double de peso (`1/taxa`): o último do evento. */
  weight: number;
  /** O blob do ambiente (`beta` | `production`, #515): o único que muda entre os dois. */
  env: number;
}

/** A coluna (1 em diante) do único blob que difere entre o ponto do beta e o da produção. */
function envColumn(beta: string[], production: string[]): number {
  const diff = production.flatMap((blob, i) => (blob === beta[i] ? [] : [i + 1]));
  expect(diff).toHaveLength(1);
  expect(production[(diff[0] as number) - 1]).toBe('production');
  return diff[0] as number;
}
/** Eventos de cada dataset do ADR 015 e as colunas que gravam. `admin`: conferido no admin. */
const DATASETS: Record<string, Map<string, Schema | 'admin'>> = {
  gabi_backend: new Map<string, Schema | 'admin'>([
    [
      'request',
      (() => {
        const pointOn = (host: string) =>
          requestPoint({
            pathname: '/',
            method: 'GET',
            host,
            status: 200,
            durationMs: 1,
            r2: ZERO,
            weight: 1,
          });
        const point = pointOn('localhost');
        const beta = pointOn('beta-gabi-archive.s2gabbriela.workers.dev');
        const doubles = point.doubles.length;
        const env = envColumn(beta.blobs, point.blobs);
        return { blobs: point.blobs.length, doubles, weight: doubles, env };
      })(),
    ],
    ['admin', 'admin'],
  ]),
  gabi_rum: new Map<string, Schema | 'admin'>(
    RUM_SAMPLES.map((event) => {
      const point = rumPoint(event, 1, 'production');
      const doubles = point.doubles.length;
      const env = envColumn(rumPoint(event, 1, 'beta').blobs, point.blobs);
      return [event.t, { blobs: point.blobs.length, doubles, weight: doubles, env }];
    })
  ),
};

const queries = dashboard.panels.flatMap((panel) =>
  (panel.targets ?? []).map((target) => ({ panel, target, sql: target.query }))
);

/** Formatos de célula que mostram o valor como texto (o `json-view` e outros ficam de fora). */
const SAFE_CELL_TYPES = new Set(['auto', 'color-text', 'color-background', 'gauge']);

/** Modos antigos de célula da tabela (`custom.displayMode`) que não mostram o valor como texto. */
const UNSAFE_DISPLAY_MODES = new Set(['json-view', 'image']);

/** Uma configuração, direta (`chave: valor`) ou de override (`{ id, value }`), que exporia o valor. */
function unsafeSetting(name: string, value: unknown, at: string): string[] {
  if (name === 'mode' && value === 'html') {
    return [`${at}: html`];
  }
  if (name === 'cellOptions') {
    const type = (value as { type?: unknown } | null)?.type;
    return typeof type === 'string' && SAFE_CELL_TYPES.has(type) ? [] : [`${at}: célula ${type}`];
  }
  if (name === 'displayMode' && typeof value === 'string' && UNSAFE_DISPLAY_MODES.has(value)) {
    return [`${at}: célula ${value}`];
  }
  if ((name === 'links' || name === 'dataLinks') && Array.isArray(value) && value.length > 0) {
    return [`${at}: link`];
  }
  return [];
}

/**
 * O que, num painel, poderia interpretar o texto gravável do RUM: modo HTML, célula fora dos
 * formatos de texto, link (`links`/`dataLinks` não vazio) ou variável do Grafana que injeta o
 * dado (`${__value}`, `${__data}`, `${__field}`…), tanto na chave direta quanto num override
 * (`fieldConfig.overrides[].properties[]`, `{ id: 'custom.cellOptions', value }`). Chaves vazias,
 * como o Grafana exporta, passam.
 */
function unsafeRendering(node: unknown, path = ''): string[] {
  if (typeof node === 'string') {
    return /\$\{?__/.test(node) ? [`${path}: variável do Grafana`] : [];
  }
  if (!node || typeof node !== 'object') {
    return [];
  }
  if (Array.isArray(node)) {
    return node.flatMap((item, i) => unsafeRendering(item, `${path}[${i}]`));
  }
  const { id, value } = node as { id?: unknown; value?: unknown };
  const override =
    typeof id === 'string' && 'value' in node
      ? unsafeSetting(id.split('.').pop() ?? id, value, `${path}{${id}}`)
      : [];
  return [
    ...override,
    ...Object.entries(node).flatMap(([key, child]) => [
      ...unsafeSetting(key, child, `${path}.${key}`),
      ...unsafeRendering(child, `${path}.${key}`),
    ]),
  ];
}

function tablesOf(sql: string): string[] {
  return [...sql.matchAll(/\b(?:FROM|JOIN)\s+([\w.]+)/gi)].map((m) => m[1] as string);
}

function eventsOf(sql: string): string[] {
  return [...sql.matchAll(/\bblob1 = '(\w+)'/g)].map((m) => m[1] as string);
}

describe('observability/grafana/gabi.json', () => {
  it('é um painel Classic com uid fixo, sem id, sem atualização automática', () => {
    expect(dashboard.id).toBeNull();
    expect(dashboard.uid).toBe('gabi-archive');
    expect(dashboard.schemaVersion).toBe(42);
    expect(dashboard.refresh).toBe('');
    const ids = dashboard.panels.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('o datasource é uma variável do plugin Altinity, usada por todo painel com consulta', () => {
    expect(dashboard.templating.list).toEqual([
      expect.objectContaining({ name: 'datasource', type: 'datasource', query: PLUGIN }),
    ]);
    expect(queries.length).toBeGreaterThan(0);
    for (const { panel, target } of queries) {
      expect(panel.datasource, panel.title).toEqual({ type: PLUGIN, uid: DS_VAR });
      expect(target.datasource, panel.title).toEqual({ type: PLUGIN, uid: DS_VAR });
    }
  });

  it('cobre os dois datasets e todos os eventos que o issue pede', () => {
    const seen = new Set(queries.map(({ sql }) => `${tablesOf(sql)[0]}:${eventsOf(sql)[0]}`));
    for (const key of [
      'gabi_backend:request',
      'gabi_backend:admin',
      'gabi_rum:vital',
      'gabi_rum:media',
      'gabi_rum:error',
    ]) {
      expect(seen, key).toContain(key);
    }
  });

  it('toda consulta lê só um dataset do ADR 015, um evento dele e as colunas dele', () => {
    for (const { panel, sql } of queries) {
      const tables = tablesOf(sql);
      expect(tables, panel.title).toHaveLength(1);
      const events = DATASETS[tables[0] as string];
      expect(events, `${panel.title}: dataset ${tables[0]}`).toBeDefined();
      expect(sql, panel.title).not.toMatch(/\b(?:JOIN|UNION)\b/i);
      const event = eventsOf(sql);
      expect(event, panel.title).toHaveLength(1);
      const schema = events?.get(event[0] as string);
      expect(schema, `${panel.title}: evento ${event[0]}`).toBeDefined();
      if (schema === 'admin' || !schema) {
        continue;
      }
      for (const [, kind, n] of sql.matchAll(/\b(blob|double)(\d+)\b/g)) {
        const max = kind === 'blob' ? schema.blobs : schema.doubles;
        expect(Number(n), `${panel.title}: ${kind}${n}`).toBeLessThanOrEqual(max);
        expect(Number(n), `${panel.title}: ${kind}${n}`).toBeGreaterThanOrEqual(1);
      }
    }
  });

  it('contagem e percentil dos eventos amostrados levam o peso do gabi', () => {
    for (const { panel, sql } of queries) {
      const schema = DATASETS[tablesOf(sql)[0] as string]?.get(eventsOf(sql)[0] as string);
      if (!schema || schema === 'admin') {
        continue;
      }
      // Todo `_sample_interval` vem multiplicado pelo double de peso do evento.
      const uses = [...sql.matchAll(/_sample_interval(?: \* double(\d+))?/g)];
      expect(uses.length, panel.title).toBeGreaterThan(0);
      for (const [use, n] of uses) {
        expect(Number(n), `${panel.title}: ${use}`).toBe(schema.weight);
      }
    }
  });

  it('toda consulta do site mostra só a produção, filtrando o blob de ambiente do evento', () => {
    // #529: beta e produção gravam nos mesmos datasets (#515). O filtro fixo tira só o `beta`: o
    // ponto antigo, sem a coluna, fica, venha ela como `''` ou como `NULL`. O `blobN != 'beta'`
    // descartaria o `NULL`; o `if` cai no ramo falso quando a condição não é verdadeira, e a API
    // SQL do WAE só documenta o `if` entre as funções condicionais (sem `IS NULL` nem `coalesce`).
    let site = 0;
    for (const { panel, sql } of queries) {
      const schema = DATASETS[tablesOf(sql)[0] as string]?.get(eventsOf(sql)[0] as string);
      if (!schema || schema === 'admin') {
        continue;
      }
      site += 1;
      const filter = `AND if(blob${schema.env} = 'beta', 0, 1) = 1 AND timestamp >=`;
      expect(sql, panel.title).toContain(filter);
      // Nenhuma outra menção ao ambiente: nem filtro na coluna errada, nem um `!=` que perde o NULL.
      expect(sql.match(/'beta'|'production'/g), panel.title).toHaveLength(1);
    }
    expect(site).toBe(12);
  });

  it('a coluna de ambiente de cada evento é a que o README documenta', () => {
    const columns = Object.values(DATASETS)
      .flatMap((events) => [...events])
      .flatMap(([event, schema]) =>
        schema === 'admin' ? [] : [`\`${event}\` → \`blob${schema.env}\``]
      );
    expect(columns).toHaveLength(6);
    for (const column of columns) {
      expect(README, column).toContain(column);
    }
  });

  it('toda soma passa pela amostragem do WAE', () => {
    // `sum(double7)` sozinho descartaria o `_sample_interval`.
    for (const { panel, sql } of queries) {
      const calls = [...sql.matchAll(/\bsum\((?:[^()]|\([^()]*\))*\)/g)].map((m) => m[0]);
      // Uma soma com parênteses mais fundos não casaria e passaria sem conferência.
      expect(calls.length, panel.title).toBe(sql.match(/\bsum\(/g)?.length ?? 0);
      for (const call of calls) {
        expect(call, panel.title).toContain('_sample_interval');
      }
    }
  });

  it('filtro de tempo explícito e agregações que respeitam a amostragem', () => {
    for (const { panel, sql } of queries) {
      expect(sql, panel.title).toContain(
        'timestamp >= toDateTime($from) AND timestamp < toDateTime($to)'
      );
      // Sob amostragem do WAE, contagem é sum(_sample_interval), nunca count().
      expect(sql, panel.title).not.toMatch(/\bcount\s*\(/i);
      // Média e percentil sem peso também erram sob amostragem.
      expect(sql, panel.title).not.toMatch(/\b(?:avg|median|quantile|quantileExact)\s*\(/i);
      for (const [call] of sql.matchAll(/quantileExactWeighted\([^)]*\)\([^,]*, [^)]*\)\)?/g)) {
        expect(call, panel.title).toMatch(/, (?:toUInt32\()?_sample_interval[^,]*\)$/);
      }
      expect(sql, panel.title).not.toMatch(/\$timeFilter|\$timeSeries|quantileWeighted\(/);
    }
  });

  it('séries temporais começam com a coluna t (ms); tabelas não', () => {
    for (const { panel, target, sql } of queries) {
      expect(['time_series', 'table'], panel.title).toContain(target.format);
      const startsWithT = /^SELECT intDiv\(toUInt32\(timestamp\), \d+\) \* \d+ \* 1000 AS t,/.test(
        sql
      );
      expect(startsWithT, panel.title).toBe(target.format === 'time_series');
    }
  });

  it('nenhum id de conta, token ou cabeçalho de autenticação no JSON', () => {
    expect(RAW).not.toMatch(/[0-9a-f]{32}/i);
    expect(RAW).not.toMatch(/Bearer|Authorization|api\.cloudflare\.com/i);
    for (const link of dashboard.links) {
      expect(link.url).toMatch(/^https:\/\//);
    }
  });

  it('nenhum painel interpreta HTML nem monta link: o texto do RUM fica como texto', () => {
    for (const panel of dashboard.panels) {
      expect(unsafeRendering(panel), panel.title).toEqual([]);
    }
  });

  it('o README cita cada painel', () => {
    for (const panel of dashboard.panels) {
      expect(README, panel.title).toContain(panel.title);
    }
  });
});
