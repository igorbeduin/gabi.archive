// @vitest-environment node
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type Locale, parseSiteConfig } from '@gabi/catalog';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { beforeAll, describe, expect, it } from 'vitest';
import About from '../../src/components/pages-content/About/About.astro';
import { CLIENTS_ONE_COLUMN_MAX, clientColumns } from '../../src/lib/about-clients';

/**
 * #359 — no quadro do Figma do `/about` (desktop), a lista de Clientes passa a duas colunas
 * acima de N clientes, para não passar por baixo do rodapé. Com os 23 de hoje, uma coluna.
 * A geometria (nenhum item cruza o rodapé) está no `about-figma-layout.spec.ts`.
 */
const DB_DIR = join(dirname(fileURLToPath(import.meta.url)), '../../../../packages/catalog/db');
const stored = JSON.parse(readFileSync(join(DB_DIR, 'site.json'), 'utf8'));
const TWO_COLUMNS = 'about-panel__clients--two-columns';

function siteWith(count: number) {
  const clients = Array.from({ length: count }, (_, i) => `Cliente ${i + 1}, Brasil`);
  return parseSiteConfig({ ...stored, about: { ...stored.about, clients } });
}

/** Só o que o About lê; o resto de `App.Locals` não é tocado. */
function locals(site: unknown, locale: Locale) {
  return { locale, db: { site: async () => site } } as unknown as App.Locals;
}

let container: AstroContainer;

beforeAll(async () => {
  container = await AstroContainer.create();
});

describe('clientColumns', () => {
  it('N sai do quadro do Figma: 23 clientes cabem em uma coluna', () => {
    expect(CLIENTS_ONE_COLUMN_MAX).toBe(23);
  });

  it('uma coluna até N, duas acima', () => {
    expect(clientColumns(0)).toBe(1);
    expect(clientColumns(CLIENTS_ONE_COLUMN_MAX)).toBe(1);
    expect(clientColumns(CLIENTS_ONE_COLUMN_MAX + 1)).toBe(2);
    expect(clientColumns(60)).toBe(2);
  });
});

describe('/about: colunas da lista de Clientes', () => {
  for (const locale of ['pt', 'en'] as const) {
    it(`com o fixture de hoje (23), uma coluna (${locale})`, async () => {
      expect(stored.about.clients).toHaveLength(23);
      const html = await container.renderToString(About, {
        locals: locals(parseSiteConfig(stored), locale),
      });
      expect(html).toContain('about-panel__clients');
      expect(html).not.toContain(TWO_COLUMNS);
    });

    it(`com N clientes, uma coluna (${locale})`, async () => {
      const html = await container.renderToString(About, {
        locals: locals(siteWith(CLIENTS_ONE_COLUMN_MAX), locale),
      });
      expect(html).not.toContain(TWO_COLUMNS);
    });

    it(`com N+1 clientes, duas colunas (${locale})`, async () => {
      const html = await container.renderToString(About, {
        locals: locals(siteWith(CLIENTS_ONE_COLUMN_MAX + 1), locale),
      });
      expect(html).toContain(TWO_COLUMNS);
      expect(html).toContain(`Cliente ${CLIENTS_ONE_COLUMN_MAX + 1}, Brasil`);
    });
  }
});
