import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_R2_MEDIA_BASE } from '@gabi/catalog/resolve-url';
import { describe, expect, it } from 'vitest';
import { R2_MEDIA_HOST, R2_PUBLIC } from '../e2e/fixtures/r2-media';

// Toda spec E2E do site usa o `test` que responde a mídia do R2 localmente (#191). Uma spec nova
// que importasse `test` de `@playwright/test` voltaria a depender da velocidade do r2.dev. Olha as
// specs de `tests/e2e/` (sem subpastas: as specs ficam todas ali); o `import type` é permitido.
const E2E = join(import.meta.dirname, '..', 'e2e');

describe('E2E do site sem depender do r2.dev (#191)', () => {
  it('nenhuma spec importa test ou expect direto de @playwright/test', () => {
    const specs = readdirSync(E2E).filter((name) => name.endsWith('.spec.ts'));
    expect(specs.length).toBeGreaterThan(20);
    const offenders = specs.filter((name) =>
      /^(?:import|export)\s+(?!type\b)[^;]*from\s+['"]@playwright\/test['"]|\bimport\(\s*['"]@playwright\/test['"]\s*\)(?!\.)/m.test(
        readFileSync(join(E2E, name), 'utf8')
      )
    );
    expect(offenders).toEqual([]);
  });

  it('o padrão da mídia local casa com a URL pública do bucket (ADR 020)', () => {
    // Se a mídia trocar de host e o padrão não, a suíte volta a buscar a mídia na rede.
    expect(R2_PUBLIC.test(`${DEFAULT_R2_MEDIA_BASE}/archive/ph-flor-01.jpg`)).toBe(true);
    expect(R2_PUBLIC.test(`https://evil.example/${R2_MEDIA_HOST}/a.jpg`)).toBe(false);
    expect(R2_MEDIA_HOST).toBe(new URL(DEFAULT_R2_MEDIA_BASE).host);
  });
});
