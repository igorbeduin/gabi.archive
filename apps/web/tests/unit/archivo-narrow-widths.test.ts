import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * #745 — a tabela de larguras dos glifos (`src/lib/archivo-narrow-widths.ts`) é gerada das fontes
 * que o site serve, e o cabeçalho dela leva o sha256 de cada uma. Fonte trocada sem gerar a tabela
 * de novo deixaria o layout da `/contato` medindo os rótulos com a fonte antiga.
 */
const WEB = join(import.meta.dirname, '..', '..');
const TABLE = readFileSync(join(WEB, 'src/lib/archivo-narrow-widths.ts'), 'utf8');
const FONTS = [
  'archivo-narrow-latin-wght-normal.woff2',
  'archivo-narrow-latin-ext-wght-normal.woff2',
];

describe('tabela de larguras da Archivo Narrow (#745)', () => {
  for (const font of FONTS) {
    it(`o sha256 de ${font} é o do cabeçalho da tabela`, () => {
      const recorded = TABLE.match(new RegExp(`\`${font}\`: sha256 ([0-9a-f]{64})`))?.[1];
      const actual = createHash('sha256')
        .update(readFileSync(join(WEB, 'public/fonts', font)))
        .digest('hex');
      expect(
        recorded,
        `a fonte ${font} mudou ou a tabela não a registra: rode \`npm run fonts:widths\``
      ).toBe(actual);
    });
  }
});
