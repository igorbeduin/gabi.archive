/**
 * Gera `apps/web/src/lib/archivo-narrow-widths.ts` (#745): o avanço de cada glifo da Archivo Narrow
 * no peso 400, lido das fontes que o site serve (`apps/web/public/fonts/archivo-narrow-{latin,
 * latin-ext}-wght-normal.woff2`, a do latim primeiro). O layout da `/contato` mede os rótulos com
 * essa tabela (`labelWidth` de `apps/web/src/lib/contact-layout.ts`).
 *
 * Uso: `npm run fonts:widths`, sempre que um `.woff2` mudar. O cabeçalho gerado leva o sha256 de
 * cada fonte, e `apps/web/tests/unit/archivo-narrow-widths.test.ts` falha se elas mudarem sem a
 * tabela ser gerada de novo.
 *
 * Lê as fontes com o `fontkitten`, que já vem no `node_modules` como dependência do Astro (via
 * `fontace`). Não é dependência declarada do projeto de propósito: só este gerador o usa, à mão.
 * Se um dia sair do `node_modules`, instale-o só para rodar o gerador.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { create } from 'fontkitten';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const FONT_DIR = 'apps/web/public/fonts';
const FONTS = [
  'archivo-narrow-latin-wght-normal.woff2',
  'archivo-narrow-latin-ext-wght-normal.woff2',
];
const OUT = 'apps/web/src/lib/archivo-narrow-widths.ts';

/** ASCII, Latin-1 (sem o hífen invisível), Latin Extended-A e a pontuação tipográfica comum. */
function characters() {
  const chars = [];
  const range = (from, to) => {
    for (let c = from; c <= to; c++) {
      if (c !== 0xad) {
        chars.push(String.fromCodePoint(c));
      }
    }
  };
  range(0x20, 0x7e);
  range(0xa1, 0xff);
  range(0x100, 0x17f);
  chars.push(...'–—‘’‚“”„•…€™');
  return chars;
}

const buffers = FONTS.map((name) => readFileSync(join(root, FONT_DIR, name)));
const fonts = buffers.map((buffer) => create(buffer));
const groups = new Map();
for (const char of characters()) {
  const codePoint = char.codePointAt(0);
  const font = fonts.find((f) => f.hasGlyphForCodePoint(codePoint));
  if (!font) {
    throw new Error(`Sem glifo para ${JSON.stringify(char)} nas fontes da Archivo Narrow.`);
  }
  const width = Math.round(
    (font.glyphForCodePoint(codePoint).advanceWidth / font.unitsPerEm) * 1000
  );
  groups.set(width, (groups.get(width) ?? '') + char);
}
const rows = [...groups.entries()]
  .sort(([a], [b]) => a - b)
  .map(([width, chars]) => `  [${width}, ${JSON.stringify(chars)}],`);
const hashes = FONTS.map(
  (name, i) => ` * - \`${name}\`: sha256 ${createHash('sha256').update(buffers[i]).digest('hex')}`
);

const source = `/**
 * GERADO por \`scripts/fonts/archivo-narrow-widths.mjs\` (\`npm run fonts:widths\`); não edite à mão.
 *
 * Avanço de cada glifo da Archivo Narrow no peso 400 (o da \`/contato\`), em milésimos de \`em\`, sem o
 * espaçamento entre letras (#745), lido das fontes que o site serve, a do latim primeiro, em
 * \`${FONT_DIR}/\`: ASCII, Latin-1, Latin Extended-A e a pontuação tipográfica comum. Batem
 * com a largura medida no Chromium. Fontes de origem (\`archivo-narrow-widths.test.ts\` confere):
${hashes.join('\n')}
 */
const GROUPS: [number, string][] = [
${rows.join('\n')}
];

/** Caractere fora da tabela (outra escrita): 1 em, mais largo que todo glifo dela. */
const UNKNOWN_WIDTH = 1;
/** Emoji (desenhado pela fonte de emoji do sistema, mais largo que uma letra). */
const PICTOGRAPHIC_WIDTH = 1.3;
const PICTOGRAPHIC = /\\p{Extended_Pictographic}/u;
/** Junção e seletores de variação dos emoji: não desenham nada sozinhos. */
const INVISIBLE = /[\\u200D\\uFE0E\\uFE0F]/u;

const WIDTHS = new Map<string, number>(
  GROUPS.flatMap(([width, chars]) => [...chars].map((char) => [char, width / 1000] as const))
);

/** Avanço do glifo de \`char\` na Archivo Narrow, em \`em\`. */
export function glyphWidth(char: string): number {
  const width = WIDTHS.get(char);
  if (width !== undefined) {
    return width;
  }
  if (INVISIBLE.test(char)) {
    return 0;
  }
  return PICTOGRAPHIC.test(char) ? PICTOGRAPHIC_WIDTH : UNKNOWN_WIDTH;
}
`;
writeFileSync(join(root, OUT), source);
// No formato do Biome do repositório (o binário local, nunca `npx`), para o `lint` passar e gerar de
// novo dar o mesmo arquivo.
const format = spawnSync(join(root, 'node_modules/.bin/biome'), ['format', '--write', OUT], {
  cwd: root,
  stdio: 'inherit',
});
if (format.status !== 0) {
  throw new Error('O Biome não formatou o arquivo gerado.');
}
console.log(`${OUT}: ${groups.size} larguras, ${characters().length} caracteres`);
