import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// A espera de navegação do `ClientRouter` depende de um sinal, não de tempo (#785). O Astro só põe
// `data-astro-transition` no `<html>` depois de buscar a página nova, então esperar a ausência dele
// logo depois de um clique ou de um `goBack` passa antes de a navegação começar. Só o helper
// (`settleRouterNavigation`, que arma antes o `astro:page-load`) e o teste dele olham o atributo.
const E2E = join(import.meta.dirname, '..', 'e2e');
const SETTLE = join(E2E, 'fixtures', 'settle.ts');
const ALLOWED = new Set(['settle-helpers.spec.ts']);

/** O corpo de uma função exportada de `settle.ts`, até a próxima declaração de topo. */
function functionBody(source: string, name: string): string {
  const start = source.indexOf(`export async function ${name}(`);
  expect(start, `${name} não existe em fixtures/settle.ts`).toBeGreaterThanOrEqual(0);
  const end = source.indexOf('\n}\n', start);
  return source.slice(start, end);
}

describe('espera de navegação dos E2E por sinal (#785)', () => {
  it('nenhuma spec espera data-astro-transition por conta própria', () => {
    const specs = readdirSync(E2E).filter((name) => name.endsWith('.spec.ts'));
    expect(specs.length).toBeGreaterThan(20);
    const offenders = specs.filter(
      (name) =>
        !ALLOWED.has(name) &&
        readFileSync(join(E2E, name), 'utf8').includes('data-astro-transition')
    );
    expect(offenders).toEqual([]);
  });

  it('settleRouterNavigation arma o astro:page-load antes de navegar e o espera antes da transição', () => {
    const body = functionBody(readFileSync(SETTLE, 'utf8'), 'settleRouterNavigation');
    const arm = body.indexOf('await armPageLoad(page)');
    const navigate = body.indexOf('await navigate()');
    const pageLoad = body.indexOf('await pageLoad()');
    const transition = body.indexOf('data-astro-transition');
    expect(arm, 'arma o astro:page-load').toBeGreaterThanOrEqual(0);
    expect(navigate, 'arma antes de navegar').toBeGreaterThan(arm);
    expect(pageLoad, 'espera o evento depois de navegar').toBeGreaterThan(navigate);
    expect(transition, 'só então olha a transição').toBeGreaterThan(pageLoad);
  });

  it('o helper antigo, que só esperava a transição, não volta', () => {
    expect(readFileSync(SETTLE, 'utf8')).not.toMatch(/export async function settleNavigation\b/);
  });
});
