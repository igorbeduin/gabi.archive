import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { adminPoint } from '../../functions/lib/metrics';

// Painel do Grafana como código (#162): as consultas do evento `admin` em
// `observability/grafana/gabi.json` só leem as colunas que o `adminPoint` grava. O resto do
// painel é conferido no site (`apps/web/tests/unit/grafana-dashboard.test.ts`).

const repoRoot = resolve(import.meta.dirname, '../../../..');
const dashboard = JSON.parse(
  readFileSync(resolve(repoRoot, 'observability/grafana/gabi.json'), 'utf8')
) as { panels: { title: string; targets?: { query: string }[] }[] };

const point = adminPoint('save', 200, 1, 1);
const adminQueries = dashboard.panels.flatMap((panel) =>
  (panel.targets ?? [])
    .filter((target) => /\bblob1 = 'admin'/.test(target.query))
    .map((target) => ({ title: panel.title, sql: target.query }))
);

describe('observability/grafana/gabi.json — admin', () => {
  it('tem painéis de operações do admin, só no gabi_backend', () => {
    expect(adminQueries.length).toBeGreaterThan(0);
    for (const { title, sql } of adminQueries) {
      expect(
        [...sql.matchAll(/\bFROM\s+([\w.]+)/gi)].map((m) => m[1]),
        title
      ).toEqual(['gabi_backend']);
    }
  });

  it('só lê as colunas que o adminPoint grava', () => {
    for (const { title, sql } of adminQueries) {
      for (const [, kind, n] of sql.matchAll(/\b(blob|double)(\d+)\b/g)) {
        const max = kind === 'blob' ? point.blobs.length : point.doubles.length;
        expect(Number(n), `${title}: ${kind}${n}`).toBeLessThanOrEqual(max);
        expect(Number(n), `${title}: ${kind}${n}`).toBeGreaterThanOrEqual(1);
      }
    }
  });

  it('cobre duração e erros das operações', () => {
    const all = adminQueries.map(({ sql }) => sql).join('\n');
    // double1 = duração; blob3 = ok/erro (ADR 015).
    expect(all).toMatch(/quantileExactWeighted\(0\.95\)\(double1,/);
    expect(all).toMatch(/blob3 = 'erro'/);
  });
});
