import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Nenhuma expressão regular do código dos apps termina em "barras até o fim" sem âncora no início
 * (`/\/+$/`), porque num caminho como `/////…/a` ela é quadrática (#602, #645): o motor tenta cada
 * barra como começo. O caminho vem da URL, então quem pede escolhe o tamanho.
 *
 * O teste não sabe de onde vem o texto, e um `const path = url.pathname` esconderia a origem de
 * qualquer busca por nome. Por isso ele reprova **todo** uso, fora os de `ALLOWED`, com a contagem
 * exata e o motivo: só entram ali origens de configuração do build, que não são caminho de URL. Para
 * um caminho, use um laço (`adminPathOf`) ou uma expressão ancorada (`isHomePath`).
 *
 * Limites:
 * - lê o texto, não a árvore do código: vê a expressão literal (`/…/`) e a string literal passada ao
 *   `RegExp`, numa linha só. Expressão montada em variável ou por concatenação fica fora;
 * - a separação por `|` é textual, e um `|` dentro de uma classe (`[|/]`) engana a conta;
 * - as linhas de comentário (que começam com `//`, `*` ou `/*`) ficam de fora;
 * - só esta classe: outra expressão quadrática (`/\s+$/`, `/[^/]+$/`) passa;
 * - só o `src` e o `functions` de cada app: o `packages/catalog` usa a expressão em bases de mídia da
 *   configuração e não recebe o caminho da URL.
 */

type Source = { path: string; text: string };

const CONFIGURED_ORIGIN =
  'Origem do site público, do `PUBLIC_SITE_ORIGIN` do build: configuração, não caminho de URL.';

/** Caminhos relativos à raiz do repositório. */
const ALLOWED: Record<string, { count: number; reason: string }> = {
  'apps/admin/src/layouts/AdminLayout.astro': { count: 1, reason: CONFIGURED_ORIGIN },
  'apps/admin/src/lib/public-site.ts': { count: 2, reason: CONFIGURED_ORIGIN },
  'apps/admin/src/lib/directory-board.ts': {
    count: 1,
    reason: `${CONFIGURED_ORIGIN} Lida do \`data-public-origin\` que o AdminLayout põe no \`<body>\`.`,
  },
};

const ROOT = join(import.meta.dirname, '../../../..');
const CODE = /\.(astro|[cm]?[jt]sx?)$/;
const COMMENT_LINE = /^\s*(?:\/\/|\/?\*)/;

/** Expressão literal numa linha, com o que pode vir antes dela (senão a barra é uma divisão). */
const REGEX_LITERAL =
  /(?:^|[(,=:[!&|?{};>]|\breturn)\s*\/(?![*/])((?:\\.|\[(?:\\.|[^\]\\])*\]|[^/\\[])+)\//g;
/** `RegExp('…')` ou `new RegExp("…")`: a string literal, sem interpolação. */
const REGEX_STRING = /\bRegExp\(\s*(['"`])((?:\\.|(?!\1)[^\\])+)\1/g;
/** Uma ou mais barras (`\/+`, `[/]+`, `\/{1,}`, `(?:\/)+`) e o fim, com ou sem grupo em volta. */
const SLASHES_TO_END = /(?:\\?\/|\[(?!\^)[^\]]*\/[^\]]*\])\)*(?:[+*]|\{\d+,\d*\})\??\)*\$\)*$/;

function isUnanchored(source: string): boolean {
  return source.split('|').some((branch) => {
    const start = branch.replace(/^(?:\((?:\?:)?)+/, '');
    return !start.startsWith('^') && SLASHES_TO_END.test(branch);
  });
}

function regexSources(line: string): string[] {
  return [
    ...[...line.matchAll(REGEX_LITERAL)].map(([, source]) => source),
    ...[...line.matchAll(REGEX_STRING)].map(([, , source]) => source.replaceAll('\\\\', '\\')),
  ];
}

/** Quantas expressões sem âncora há no texto. */
function countUnanchored(text: string): number {
  return text
    .split('\n')
    .filter((line) => !COMMENT_LINE.test(line))
    .flatMap(regexSources)
    .filter(isUnanchored).length;
}

function filesUnder(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? filesUnder(join(dir, entry.name)) : [join(dir, entry.name)]
  );
}

/** Arquivos em que a contagem não bate com a lista (inclusive os da lista que sumiram). */
function violations(sources: Source[], allowed: Record<string, { count: number }>): string[] {
  const found = new Map(sources.map(({ path, text }) => [path, countUnanchored(text)]));
  const paths = [...new Set([...found.keys(), ...Object.keys(allowed)])].sort();
  return paths
    .map((path) => ({ path, actual: found.get(path) ?? 0, listed: allowed[path]?.count ?? 0 }))
    .filter(({ actual, listed }) => actual !== listed)
    .map(({ path, actual, listed }) => `${path}: achado ${actual}, lista ${listed}`);
}

const sources: Source[] = readdirSync(join(ROOT, 'apps'))
  .flatMap((app) => ['src', 'functions'].map((dir) => join(ROOT, 'apps', app, dir)))
  .filter((dir) => existsSync(dir))
  .flatMap(filesUnder)
  .filter((path) => CODE.test(path))
  .map((path) => ({ path: relative(ROOT, path), text: readFileSync(path, 'utf8') }));

describe('expressão de barras no fim sem âncora (#645)', () => {
  it('varre o site, o admin e as Functions', () => {
    for (const dir of ['apps/web/src/', 'apps/admin/src/', 'apps/admin/functions/']) {
      expect(
        sources.some(({ path }) => path.startsWith(dir)),
        dir
      ).toBe(true);
    }
  });

  it('só há as da lista, na contagem exata', () => {
    expect(violations(sources, ALLOWED)).toEqual([]);
  });

  it.each([
    "const path = Astro.url.pathname.replace(/\\/+$/, '') || '/';",
    "  const path = pathname.replace(/\\/+$/g, '');",
    "p.replace(/^\\/+|\\/+$/g, '')",
    "p.replace(/[/]+$/, '')",
    "p.replace(/\\/*$/, '')",
    "p.replace(/\\/{1,}$/, '')",
    "p.replace(/(?:\\/)+$/, '')",
    "p.replace(/(\\/+)$/, '')",
    'return /\\/+$/.test(p);',
    "p.replace(new RegExp('/+$'), '')",
    'p.replace(new RegExp("\\\\/+$"), "")',
  ])('reprova %s', (code) => {
    expect(countUnanchored(code)).toBe(1);
  });

  it.each([
    'return /^\\/*$/.test(stripLocale(pathname));',
    'const only = /^(?:\\/+)$/;',
    'const LEADING_SLASHES = /^\\/{2,}/;',
    "p.replace(/\\/$/, '')",
    "  // o `replace(/\\/+$/, '')` de antes era quadrático",
    " * `replace(/\\/+$/, '')`",
    'const half = total / 2 + $x / 3;',
  ])('aceita %s', (code) => {
    expect(countUnanchored(code)).toBe(0);
  });

  it('uso novo, uso a mais e arquivo da lista que sumiu reprovam', () => {
    const line = "x.replace(/\\/+$/, '');";
    const allowed = { 'a.ts': { count: 1 } };
    expect(violations([{ path: 'a.ts', text: line }], allowed)).toEqual([]);
    expect(violations([{ path: 'a.ts', text: `${line}\n${line}` }], allowed)).toEqual([
      'a.ts: achado 2, lista 1',
    ]);
    expect(violations([{ path: 'b.ts', text: line }], {})).toEqual(['b.ts: achado 1, lista 0']);
    expect(violations([], allowed)).toEqual(['a.ts: achado 0, lista 1']);
  });
});
