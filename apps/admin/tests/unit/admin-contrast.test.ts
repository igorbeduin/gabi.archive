import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * #378 / #372 / #541 / #403 — guarda de contraste do tema do admin ("Colagem"). Lê os tokens de
 * `_admin-tokens.scss` (e, por eles, os de `packages/styles/_variables.scss`) e as regras das folhas
 * que o admin carrega (achadas pelas importações a partir das páginas, sem lista fixa, mais os
 * `<style>` dos `.astro` achados no caminho), entendendo SCSS aninhado, e mede pela fórmula do WCAG 2.x cada cor de texto contra o fundo em que ela pode
 * cair (`background` ou `background-color`), inclusive o texto herdado sobre um bloco que só define
 * o fundo. Texto: >= 4,5:1. Borda de campo: >= 3:1. Também confere as cores de seção contra o menu
 * da Home do site.
 */

const here = path.dirname(fileURLToPath(import.meta.url));
const adminSrc = path.resolve(here, '../../src');
const stylesDir = path.join(adminSrc, 'styles');
const sharedVariables = path.resolve(here, '../../../../packages/styles/_variables.scss');
const homeNav = path.resolve(here, '../../../web/src/lib/home-nav.ts');

const read = (file: string): string => readFileSync(file, 'utf8');

/** Tira comentários `//` e `/* … *\/` do SCSS (os comentários citam issues com `#`). */
function stripComments(scss: string): string {
  return scss.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

/** `$nome: valor;` de primeiro nível, sem os comentários. */
function declarations(scss: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const match of stripComments(scss).matchAll(/^\s*\$([\w-]+)\s*:\s*([^;]+);/gm)) {
    out.set(match[1], match[2].trim());
  }
  return out;
}

const shared = declarations(read(sharedVariables));
const adminTokens = declarations(read(path.join(stylesDir, '_admin-tokens.scss')));

/** Valor de um token de `_variables.scss`, seguindo os apelidos (`$a: $b;`, #702). */
function sharedValue(name: string): string | undefined {
  const value = shared.get(name);
  return value?.startsWith('$') ? sharedValue(value.slice(1)) : value;
}

/** Valor hex de um token do admin, seguindo `base.$x` até `_variables.scss`. */
function tokenHex(name: string): string {
  const raw = adminTokens.get(name);
  if (raw === undefined) {
    throw new Error(`token $${name} não existe em _admin-tokens.scss`);
  }
  const value = raw.startsWith('base.$') ? sharedValue(raw.slice('base.$'.length)) : raw;
  if (!value || !/^#[0-9a-f]{6}$/i.test(value)) {
    throw new Error(`token $${name} não resolve para um hex de 6 dígitos (${raw})`);
  }
  return value.toLowerCase();
}

function luminance(hex: string): number {
  const channel = (offset: number): number => {
    const c = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

interface Rule {
  selector: string;
  props: Map<string, string>;
  /** Prelúdio do `@media` (ou outra regra `@`) mais interno em volta do bloco; `null` fora dele. */
  atRule: string | null;
}

/** Separa uma lista de seletores nas vírgulas de fora de parênteses (`:is(a, b)` fica inteiro). */
function splitSelectorList(list: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < list.length; i++) {
    if (list[i] === '(') {
      depth++;
    } else if (list[i] === ')') {
      depth--;
    } else if (list[i] === ',' && depth === 0) {
      parts.push(list.slice(start, i).trim());
      start = i + 1;
    }
  }
  parts.push(list.slice(start).trim());
  return parts;
}

/** Seletor de um bloco aninhado: o `&` vira o do pai; sem `&`, o filho é descendente do pai. */
function resolveSelector(preludes: string[]): string {
  return preludes.slice(1).reduce(
    (parents, child) =>
      splitSelectorList(parents)
        .flatMap((parent) =>
          splitSelectorList(child).map((part) =>
            part.includes('&') ? part.replaceAll('&', parent) : `${parent} ${part}`
          )
        )
        .join(', '),
    preludes[0]
  );
}

interface Frame {
  prelude: string;
  props: Map<string, string>;
}

const isAtRule = (prelude: string): boolean => prelude.startsWith('@');

/**
 * Regra de um bloco aberto (o último de `frames`): o seletor junta os blocos de seletor em volta
 * (SCSS aninhado); um bloco `@` sem seletor em volta (`@mixin`, `@font-face`) usa o próprio
 * prelúdio. `atRule` é o `@` mais interno em volta (o `@media` de um bloco aninhado no seletor).
 *
 * Limitação: o corpo de um `@mixin` é medido sob o prelúdio "@mixin …", não no seletor do
 * `@include`. A cor dele entra nas guardas, mas contra as superfícies genéricas ou o fundo do
 * próprio corpo, não contra o fundo do bloco que inclui o mixin.
 */
function ruleOf(frames: Frame[]): Rule {
  const self = frames[frames.length - 1];
  const selectors = frames.filter((frame) => !isAtRule(frame.prelude)).map((f) => f.prelude);
  const around = selectors.length > 0 ? frames : frames.slice(0, -1);
  return {
    selector: selectors.length > 0 ? resolveSelector(selectors) : self.prelude,
    props: self.props,
    atRule: around.findLast((frame) => isAtRule(frame.prelude))?.prelude ?? null,
  };
}

/** Fim da string ou da interpolação (`#{…}`) que começa em `i`, ou -1: as chaves dela não contam. */
function opaqueEnd(source: string, i: number): number {
  if (source[i] === '"' || source[i] === "'") {
    return source.indexOf(source[i], i + 1);
  }
  return source.startsWith('#{', i) ? source.indexOf('}', i) : -1;
}

/**
 * Blocos de declaração do SCSS, em qualquer nível de aninhamento, com o seletor resolvido e o
 * `@media` que os embrulha. Pula strings e interpolações (`#{…}`), que podem ter chaves.
 */
function rules(scss: string): Rule[] {
  const out: Rule[] = [];
  const source = stripComments(scss);
  const stack: Frame[] = [];
  let buffer = '';
  const flushDeclaration = () => {
    const decl = buffer.trim();
    buffer = '';
    const i = decl.indexOf(':');
    if (stack.length > 0 && i > 0 && !isAtRule(decl)) {
      stack[stack.length - 1].props.set(decl.slice(0, i).trim(), decl.slice(i + 1).trim());
    }
  };
  for (let i = 0; i < source.length; i++) {
    const end = opaqueEnd(source, i);
    if (end > i) {
      buffer += source.slice(i, end + 1);
      i = end;
      continue;
    }
    if (source[i] === '{') {
      stack.push({ prelude: buffer.trim(), props: new Map() });
      buffer = '';
    } else if (source[i] === ';' || source[i] === '}') {
      flushDeclaration();
    } else {
      buffer += source[i];
    }
    if (source[i] === '}') {
      if (stack[stack.length - 1]?.props.size) {
        out.push(ruleOf(stack));
      }
      stack.pop();
    }
  }
  return out;
}

const FORCED_COLORS = '@media (forced-colors: active)';

/** O glifo do adesivo devolvido à `color` (a do sistema) em cores forçadas (#541). */
const isForcedGlyphReset = (rule: Rule): boolean =>
  rule.atRule === FORCED_COLORS &&
  rule.props.get('-webkit-text-fill-color')?.toLowerCase() === 'currentcolor';

/** O arquivo de tokens: o único lugar com cor literal; fica fora das folhas medidas. */
const TOKENS_FILE = 'styles/_admin-tokens.scss';

const isFile = (file: string): boolean => existsSync(file) && statSync(file).isFile();
const insideAdmin = (file: string): boolean => file.startsWith(`${adminSrc}${path.sep}`);

/** Aliases do `tsconfig.json` do admin que apontam para dentro de `src/`. */
const ALIASES: Record<string, string> = {
  '@ui/': 'components/ui/',
  '@pages-content/': 'components/pages-content/',
  '@layouts/': 'layouts/',
  '@lib/': 'lib/',
};

/** `import` de `.astro`/`.ts` resolvido para um arquivo do admin; pacote e `astro:*` ficam de fora. */
function resolveModule(from: string, spec: string): string | null {
  const alias = Object.keys(ALIASES).find((prefix) => spec.startsWith(prefix));
  const base = alias
    ? path.join(adminSrc, ALIASES[alias], spec.slice(alias.length))
    : spec.startsWith('.')
      ? path.resolve(path.dirname(from), spec)
      : null;
  return base ? ([base, `${base}.ts`, path.join(base, 'index.ts')].find(isFile) ?? null) : null;
}

/** `@use`/`@forward`/`@import`/`meta.load-css` resolvido como o Sass (parcial `_x`, `_index`). */
function resolveSass(from: string, spec: string): string | null {
  if (spec.startsWith('sass:')) {
    return null;
  }
  const base = path.resolve(path.dirname(from), spec);
  const partial = path.join(path.dirname(base), `_${path.basename(base)}`);
  return (
    [base, `${base}.scss`, `${partial}.scss`, path.join(base, '_index.scss')].find(isFile) ?? null
  );
}

/** Conteúdo dos blocos `<style>` de um `.astro`. */
const styleBlocks = (astro: string): string[] =>
  [...astro.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((match) => match[1]);

const SASS_IMPORT =
  /@(?:use|forward|import)\s+['"]([^'"]+)['"]|meta\.load-css\(\s*['"]([^'"]+)['"]/g;

/** Folhas importadas por um trecho de SCSS (`@use`, `@forward`, `@import`, `meta.load-css`). */
const sassImports = (from: string, scss: string): (string | null)[] =>
  [...stripComments(scss).matchAll(SASS_IMPORT)].map((match) =>
    resolveSass(from, match[1] ?? match[2])
  );

/**
 * Arquivos que o admin carrega, relativos a `src/` (#403): sem lista fixa, seguindo as importações
 * a partir das páginas (`import` nos `.astro`/`.ts`, e `@use`, `@forward`, `@import` e
 * `meta.load-css` nas folhas e nos `<style>` dos `.astro`). Folha nova importada por um componente
 * entra sozinha; a cópia do `HaloTitle` do site, que nenhuma página usa, fica de fora.
 */
function loadedFiles(): string[] {
  const pagesDir = path.join(adminSrc, 'pages');
  const queue = readdirSync(pagesDir, { recursive: true, encoding: 'utf8' })
    .filter((file) => /\.(astro|ts)$/.test(file))
    .map((file) => path.join(pagesDir, file));
  const seen = new Set<string>();
  while (queue.length > 0) {
    const file = queue.shift() as string;
    if (seen.has(file) || !insideAdmin(file)) {
      continue;
    }
    seen.add(file);
    const text = read(file);
    const next = file.endsWith('.scss')
      ? sassImports(file, text)
      : [
          ...[...text.matchAll(/\bimport\s*(?:\(\s*|[^'"();]*?\bfrom\s*)?['"]([^'"]+)['"]/g)].map(
            (match) => resolveModule(file, match[1])
          ),
          ...(file.endsWith('.astro')
            ? styleBlocks(text).flatMap((style) => sassImports(file, style))
            : []),
        ];
    queue.push(...next.filter((target): target is string => target !== null));
  }
  return [...seen].map((file) => path.relative(adminSrc, file).split(path.sep).join('/')).sort();
}

const LOADED = loadedFiles();
const SHEETS = LOADED.filter((file) => file.endsWith('.scss') && file !== TOKENS_FILE);
/** `.astro` carregados com `<style>`: as regras deles entram na medida como as das folhas (#403). */
const ASTRO_STYLED = LOADED.filter(
  (file) => file.endsWith('.astro') && styleBlocks(read(path.join(adminSrc, file))).length > 0
);
const sheetRules = [
  ...SHEETS.map((file) => ({ file, scss: read(path.join(adminSrc, file)) })),
  ...ASTRO_STYLED.flatMap((file) =>
    styleBlocks(read(path.join(adminSrc, file))).map((scss) => ({ file, scss }))
  ),
].flatMap(({ file, scss }) => rules(scss).map((rule) => ({ ...rule, file })));

/** Superfícies onde um texto sem fundo próprio pode cair. */
const SURFACES = ['admin-bg', 'admin-sheet', 'admin-selection'];

const tokenOf = (value: string | undefined): string | null =>
  value?.match(/^\$(admin-[\w-]+)$/)?.[1] ?? null;

/**
 * Cor do glifo: o `-webkit-text-fill-color`, quando há (o adesivo do #541 põe a cor da seção em
 * `color`, só para o halo), senão a `color`.
 */
const textColorOf = (rule: Rule): string | undefined =>
  rule.props.get('-webkit-text-fill-color') ?? rule.props.get('color');

/** Token do fundo do próprio bloco: `background-color` ou `background` (#403). */
const ownBackgroundOf = (rule: Rule | undefined): string | null =>
  tokenOf(rule?.props.get('background-color')) ?? tokenOf(rule?.props.get('background'));

/** Fundo do bloco; um `::before`/`::after` sem fundo próprio fica sobre o do elemento (a estrela do Salvar). */
function backgroundOf(rule: Rule): string | null {
  const own = ownBackgroundOf(rule);
  const host = rule.selector.match(/^(.+)::(before|after)$/)?.[1];
  if (own || !host) {
    return own;
  }
  return ownBackgroundOf(sheetRules.find((other) => other.selector === host));
}

/** Pseudo-elemento sem texto (`::backdrop`, ou `content` vazio ou ausente no bloco): nada a medir. */
const isTextlessPseudo = (rule: Rule): boolean =>
  splitSelectorList(rule.selector).every((part) => part.includes('::')) &&
  !/^(['"]).+\1/.test(rule.props.get('content') ?? '');

/** `color-mix(in srgb, <cor> <pct>%, <outra>)`: a média dos canais em sRGB. */
function mix(hex: string, percent: number, other: string): string {
  const channel = (color: string, offset: number) =>
    Number.parseInt(color.slice(offset, offset + 2), 16);
  return `#${[1, 3, 5]
    .map((offset) =>
      Math.round((channel(hex, offset) * percent + channel(other, offset) * (100 - percent)) / 100)
        .toString(16)
        .padStart(2, '0')
    )
    .join('')}`;
}

/** Porcentagem de um token `$admin-mix-*` (ex.: `38%`). */
function mixPercent(name: string): number {
  const raw = adminTokens.get(name);
  if (!raw || !/^\d+%$/.test(raw)) {
    throw new Error(`token $${name} não é uma porcentagem (${raw})`);
  }
  return Number.parseInt(raw, 10);
}

/** Cores de seção do admin: `$admin-section-<chave do home-nav.ts>`. */
const SECTION_TOKENS = [...adminTokens.keys()].filter((name) => name.startsWith('admin-section-'));

describe('tema claro do admin: contraste (#378)', () => {
  it('a fórmula bate com os valores conhecidos', () => {
    expect(contrast('#ffffff', '#e8528a')).toBeCloseTo(3.5, 1);
    expect(contrast('#1a1a1a', '#e8528a')).toBeCloseTo(4.98, 1);
  });

  it('as folhas do admin só usam tokens de cor, nunca hex, rgb ou os tokens do tema escuro', () => {
    const offenders: string[] = [];
    for (const file of SHEETS) {
      const body = stripComments(read(path.join(adminSrc, file)));
      for (const bad of body.match(
        /#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(|\$color-(bg-dark|text-light|accent)\b/gi
      ) ?? []) {
        offenders.push(`${file}: ${bad}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('nenhum <style> de componente do admin traz cor literal', () => {
    const astroFiles = ['components', 'layouts', 'pages'].flatMap((dir) =>
      readdirSync(path.join(adminSrc, dir), { recursive: true, encoding: 'utf8' })
        .filter((file) => file.endsWith('.astro'))
        .map((file) => path.join(adminSrc, dir, file))
    );
    expect(astroFiles.length).toBeGreaterThan(5);
    const offenders = astroFiles.filter((file) =>
      styleBlocks(read(file)).some((style) =>
        /#[0-9a-f]{3,8}\b|rgba?\(|\$color-/i.test(stripComments(style))
      )
    );
    expect(offenders).toEqual([]);
  });

  it('o Salvar é preto com texto branco e a estrela rosa, os dois com >= 4,5:1 (#541)', () => {
    const primary = sheetRules.find((rule) => rule.selector === '.board__btn--primary');
    expect(primary).toBeDefined();
    expect(tokenOf(primary?.props.get('background'))).toBe('admin-ink');
    expect(tokenOf(primary?.props.get('color'))).toBe('admin-on-ink');
    expect(tokenHex('admin-ink')).toBe('#0a0a0a');
    expect(tokenHex('admin-on-ink')).toBe('#ffffff');
    expect(contrast(tokenHex('admin-on-ink'), tokenHex('admin-ink'))).toBeGreaterThanOrEqual(19);

    const star = sheetRules.find((rule) => rule.selector === '.board__btn--primary::before');
    expect(tokenOf(star?.props.get('color'))).toBe('admin-accent');
    expect(backgroundOf(star as Rule)).toBe('admin-ink');
    expect(contrast(tokenHex('admin-accent'), tokenHex('admin-ink'))).toBeCloseTo(5.66, 1);
  });

  it('todo texto do admin fica com >= 4,5:1 contra o fundo em que cai', () => {
    // `inherit` não traz cor nova. A `currentColor` só fica de fora na regra dos adesivos em
    // `forced-colors: active`, onde a `color` é a do sistema (guarda no teste seguinte); em
    // qualquer outro bloco ela não é token e reprova.
    const textRules = sheetRules.filter((rule) => {
      const color = textColorOf(rule);
      return color !== undefined && color !== 'inherit' && !isForcedGlyphReset(rule);
    });
    const notTokens = textRules
      .filter((rule) => !tokenOf(textColorOf(rule)))
      .map((rule) => `${rule.file} ${rule.selector}: ${textColorOf(rule)}`);
    expect(notTokens).toEqual([]);

    // Bloco com fundo próprio: o par dele. Sem fundo: qualquer superfície do admin.
    const pairs = textRules.flatMap((rule) => {
      const fg = tokenOf(textColorOf(rule)) as string;
      const ownBg = backgroundOf(rule);
      return (ownBg ? [ownBg] : SURFACES).map((bg) => ({ rule, fg, bg }));
    });
    const checked = pairs.length;
    const failures = pairs
      .map(({ rule, fg, bg }) => ({ rule, fg, bg, ratio: contrast(tokenHex(fg), tokenHex(bg)) }))
      .filter(({ ratio }) => ratio < 4.5)
      .map(
        ({ rule, fg, bg, ratio }) =>
          `${rule.file} ${rule.selector}: $${fg} sobre $${bg} = ${ratio.toFixed(2)}:1`
      );
    expect(checked).toBeGreaterThan(20);
    expect(failures).toEqual([]);
  });

  it('bloco que só define o fundo: o texto herdado (a cor do `body`) fica com >= 4,5:1 (#403)', () => {
    const body = sheetRules.find((rule) => rule.selector === 'body');
    const inherited = tokenOf(body ? textColorOf(body) : undefined);
    expect(inherited).toBe('admin-text');
    const blocks = sheetRules.filter((rule) => {
      const color = textColorOf(rule);
      return (
        (color === undefined || color === 'inherit') &&
        ownBackgroundOf(rule) !== null &&
        !isTextlessPseudo(rule)
      );
    });
    // A barra do pé, os cartões de Sobre e contato e afins: não pode cair a zero em silêncio.
    expect(blocks.length).toBeGreaterThan(5);
    const failures = blocks
      .map((rule) => ({ rule, bg: ownBackgroundOf(rule) as string }))
      .map(({ rule, bg }) => ({
        rule,
        bg,
        ratio: contrast(tokenHex(inherited as string), tokenHex(bg)),
      }))
      .filter(({ ratio }) => ratio < 4.5)
      .map(
        ({ rule, bg, ratio }) =>
          `${rule.file} ${rule.selector}: $${inherited} herdado sobre $${bg} = ${ratio.toFixed(2)}:1`
      );
    expect(failures).toEqual([]);
  });

  it('as folhas medidas vêm das importações a partir das páginas, sem lista fixa (#403)', () => {
    expect(SHEETS).toEqual(
      expect.arrayContaining([
        'styles/dashboard.scss',
        'styles/admin-global.scss',
        'components/ui/DataTable/DataTable.styles.scss',
        'components/ui/AdminDialog/AdminDialog.styles.scss',
      ])
    );
    expect(SHEETS).not.toContain(TOKENS_FILE);
  });

  it('os `<style>` dos `.astro` carregados entram na medida, não só na guarda de cor literal (#403)', () => {
    const cleanup = 'components/pages-content/MediaCleanup/MediaCleanup.astro';
    expect(ASTRO_STYLED).toContain(cleanup);
    expect(
      sheetRules.some((rule) => rule.file === cleanup && rule.selector === '.cleanup__list')
    ).toBe(true);
  });

  it('o parser entende SCSS aninhado, `background-color` e o `@media` dentro do seletor (#403)', () => {
    const parsed = rules(`
      .a {
        color: $admin-text;
        &__b { background-color: $admin-sheet; }
        .c, &:hover { color: $admin-text-pink; }
        @media (forced-colors: active) { color: currentColor; }
        [data-k='#{$k}'] { content: '{;}'; --k: #{$k}; }
      }
    `);
    expect(
      parsed.map((rule) => [rule.selector, rule.atRule, Object.fromEntries(rule.props)])
    ).toEqual([
      ['.a__b', null, { 'background-color': '$admin-sheet' }],
      ['.a .c, .a:hover', null, { color: '$admin-text-pink' }],
      ['.a', FORCED_COLORS, { color: 'currentColor' }],
      [".a [data-k='#{$k}']", null, { content: "'{;}'", '--k': '#{$k}' }],
      ['.a', null, { color: '$admin-text' }],
    ]);
  });

  it('só os adesivos, em cores forçadas, pintam o glifo com `currentColor` (#541)', () => {
    const resets = sheetRules.filter(
      (rule) => rule.props.get('-webkit-text-fill-color')?.toLowerCase() === 'currentcolor'
    );
    expect(
      resets.map((rule) => ({
        file: rule.file,
        atRule: rule.atRule,
        selectors: rule.selector.split(',').map((part) => part.trim()),
      }))
    ).toEqual([
      {
        file: 'styles/dashboard.scss',
        atRule: FORCED_COLORS,
        selectors: ['.admin-nav__label', '.board__heading h1'],
      },
    ]);
  });

  it('o rosa da marca só é cor de texto na estrela do Salvar, sobre o preto (#541)', () => {
    const asText = sheetRules.filter((rule) => textColorOf(rule) === '$admin-accent');
    expect(asText.map((rule) => [rule.selector, backgroundOf(rule)])).toEqual([
      ['.board__btn--primary::before', 'admin-ink'],
    ]);
    expect(contrast(tokenHex('admin-text-pink'), tokenHex('admin-sheet'))).toBeGreaterThanOrEqual(
      7
    );
  });

  it('a borda de campo tem >= 3:1 contra a folha e o fundo', () => {
    for (const bg of ['admin-sheet', 'admin-bg']) {
      expect(contrast(tokenHex('admin-border-field'), tokenHex(bg))).toBeGreaterThanOrEqual(3);
    }
  });

  it('as cores de seção são os `haloColor` do menu da Home do site (#541)', () => {
    const site = new Map(
      [...read(homeNav).matchAll(/key:\s*'([\w-]+)'[^}]*?haloColor:\s*'(#[0-9a-f]{6})'/gi)].map(
        (match) => [match[1], match[2].toLowerCase()]
      )
    );
    expect([...site.keys()].sort()).toEqual([
      'about',
      'archive',
      'branding',
      'colagens',
      'contato',
      'trabalhos',
    ]);
    for (const [key, color] of site) {
      expect(tokenHex(`admin-section-${key}`), key).toBe(color);
    }
    // Fora do site, só o neutro (Limpeza e Métricas).
    const extra = SECTION_TOKENS.filter((name) => !site.has(name.slice('admin-section-'.length)));
    expect(extra).toEqual(['admin-section-neutral']);
  });

  it('o texto fica com >= 4,5:1 sobre cada cor de seção e sobre as misturas dela (#541)', () => {
    expect(SECTION_TOKENS.length).toBe(7);
    const sheet = tokenHex('admin-sheet');
    const text = tokenHex('admin-text');
    const failures: string[] = [];
    const check = (fg: string, label: string, bg: string) => {
      const ratio = contrast(tokenHex(fg), bg);
      if (ratio < 4.5) {
        failures.push(`$${fg} sobre ${label} (${bg}) = ${ratio.toFixed(2)}:1`);
      }
    };
    for (const name of SECTION_TOKENS) {
      const color = tokenHex(name);
      // O adesivo (halo), o filtro ativo e o fundo cheio.
      check('admin-text', name, color);
      for (const mixName of ['admin-mix-row-hover', 'admin-mix-row-selected', 'admin-mix-bulk']) {
        const bg = mix(color, mixPercent(mixName), sheet);
        check('admin-text', `${name} ${mixName}`, bg);
        // "Sem data" e afins na linha da tabela.
        check('admin-text-pink', `${name} ${mixName}`, bg);
      }
      // O cinza secundário (id da peça, "—") na linha em hover.
      check(
        'admin-text-muted',
        `${name} admin-mix-row-hover`,
        mix(color, mixPercent('admin-mix-row-hover'), sheet)
      );
    }
    expect(failures).toEqual([]);
    // A cor mais escura da paleta do menu (#702): o roxinho do Branding.
    expect(contrast(text, tokenHex('admin-section-branding'))).toBeCloseTo(6.21, 1);
  });

  it('na linha marcada, o cinza secundário passa de 4,5:1 e ainda herda o texto (#541, #702)', () => {
    const selected = mixPercent('admin-mix-row-selected');
    const ratios = SECTION_TOKENS.map((name) =>
      contrast(tokenHex('admin-text-muted'), mix(tokenHex(name), selected, tokenHex('admin-sheet')))
    );
    // Com a paleta lavada do menu (#702) todas passam; o roxinho do Branding é o mais justo
    // (4,53:1). Era o azul do Acervo (4,28:1) que pedia a regra abaixo; ela fica como folga para
    // uma cor de seção mais escura.
    expect(Math.min(...ratios)).toBeGreaterThanOrEqual(4.5);
    const override = sheetRules.find(
      (rule) =>
        rule.selector.includes('.is-selected') &&
        rule.selector.includes('.data-table__id') &&
        rule.selector.includes('.data-table__none')
    );
    expect(override?.props.get('color')).toBe('inherit');
  });

  it('o admin não altera nenhum token compartilhado: só lê `packages/styles`', () => {
    expect(tokenHex('admin-accent')).toBe('#e8528a');
    expect(tokenHex('admin-bg')).toBe('#f2f2f2');
    expect(tokenHex('admin-text')).toBe('#1a1a1a');
  });
});
