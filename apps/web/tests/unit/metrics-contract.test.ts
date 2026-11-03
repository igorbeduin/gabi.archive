import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// O site e o admin não importam um do outro: `DataPoint`, `MetricsDataset` e `recordSafely` têm
// duas cópias, que precisam ficar iguais (ADR 015, "Duas cópias do contrato mínimo", #213).

const repoRoot = resolve(import.meta.dirname, '../../../..');
const COPIES = ['apps/web/src/lib/metrics.ts', 'apps/admin/functions/lib/metrics.ts'];

/** O texto de cada declaração do contrato, do `export` até a `}` que fecha no começo da linha. */
function contract(path: string): string[] {
  const source = readFileSync(resolve(repoRoot, path), 'utf8');
  return [
    /^export interface DataPoint \{[\s\S]*?^\}/m,
    /^export interface MetricsDataset \{[\s\S]*?^\}/m,
    /^export function recordSafely\([\s\S]*?^\}/m,
  ].map((pattern) => source.match(pattern)?.[0] ?? `ausente em ${path}`);
}

describe('contrato de métricas (#213)', () => {
  it('as duas cópias de DataPoint, MetricsDataset e recordSafely são iguais', () => {
    const [web, admin] = COPIES.map(contract);
    expect(web.every((text) => text.startsWith('export'))).toBe(true);
    expect(admin).toEqual(web);
  });
});
