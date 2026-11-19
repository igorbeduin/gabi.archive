import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * #378 / #372 / #541 — guarda de contraste do tema do admin ("Colagem"). Lê os tokens de
 * `_admin-tokens.scss` (e, por eles, os de `packages/styles/_variables.scss`) e as regras das folhas
 * do admin (`dashboard.scss`, `admin-global.scss` e as dos componentes de tabela e modal), e mede
 * pela fórmula do WCAG 2.x cada cor de texto contra o fundo em que ela pode cair. Texto: >= 4,5:1.
 * Borda de campo: >= 3:1. Também confere as cores de seção contra o menu da Home do site.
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

/** Valor hex de um token do admin, seguindo `base.$x` até `_variables.scss`. */
function tokenHex(name: string): string {
  const raw = adminTokens.get(name);
  if (raw === undefined) {
    throw new Error(`token $${name} não existe em _admin-tokens.scss`);
  }
  const value = raw.startsWith('base.$') ? shared.get(raw.slice('base.$'.length)) : raw;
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

/** A regra `@` mais interna ainda aberta na posição `index` do SCSS sem comentários. */
function enclosingAtRule(source: string, index: number): string | null {
  const open: string[] = [];
  let start = 0;
  for (let i = 0; i < index; i++) {
    if (source[i] === '{') {
      open.push(source.slice(start, i).trim());
      start = i + 1;
    } else if (source[i] === '}') {
      open.pop();
      start = i + 1;
    } else if (source[i] === ';') {
      start = i + 1;
    }
  }
  return open.findLast((prelude) => prelude.startsWith('@')) ?? null;
}

/** Blocos de declaração (os mais internos), com o seletor e o `@media` que os embrulha. */
function rules(scss: string): Rule[] {
  const out: Rule[] = [];
  const source = stripComments(scss);
  const re = /([^{};]+)\{([^{}]*)\}/g;
  for (const match of source.matchAll(re)) {
    const props = new Map<string, string>();
    for (const decl of match[2].split(';')) {
      const i = decl.indexOf(':');
      if (i > 0) {
        props.set(decl.slice(0, i).trim(), decl.slice(i + 1).trim());
      }
    }
    out.push({
      selector: match[1].trim(),
      props,
      atRule: enclosingAtRule(source, match.index ?? 0),
    });
  }
  return out;
}

const FORCED_COLORS = '@media (forced-colors: active)';

/** O glifo do adesivo devolvido à `color` (a do sistema) em cores forçadas (#541). */
const isForcedGlyphReset = (rule: Rule): boolean =>
  rule.atRule === FORCED_COLORS &&
  rule.props.get('-webkit-text-fill-color')?.toLowerCase() === 'currentcolor';

/** Folhas do admin, relativas a `src/`. As da tabela e do modal entram pelo `dashboard.scss`. */
const SHEETS = [
  'styles/dashboard.scss',
  'styles/admin-global.scss',
  'components/ui/DataTable/DataTable.styles.scss',
  'components/ui/AdminDialog/AdminDialog.styles.scss',
];
const sheetRules = SHEETS.flatMap((file) =>
  rules(read(path.join(adminSrc, file))).map((rule) => ({ ...rule, file }))
);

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

/** Fundo do bloco; um `::before`/`::after` sem fundo próprio fica sobre o do elemento (a estrela do Salvar). */
function backgroundOf(rule: Rule): string | null {
  const own = tokenOf(rule.props.get('background'));
  const host = rule.selector.match(/^(.+)::(before|after)$/)?.[1];
  if (own || !host) {
    return own;
  }
  return tokenOf(sheetRules.find((other) => other.selector === host)?.props.get('background'));
}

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
      [...read(file).matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].some((style) =>
        /#[0-9a-f]{3,8}\b|rgba?\(|\$color-/i.test(stripComments(style[1]))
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
    expect(contrast(text, tokenHex('admin-section-archive'))).toBeCloseTo(5.57, 1);
  });

  it('na linha marcada, o cinza secundário herda o texto onde não passa de 4,5:1 (#541)', () => {
    const selected = mixPercent('admin-mix-row-selected');
    const failing = SECTION_TOKENS.filter(
      (name) =>
        contrast(
          tokenHex('admin-text-muted'),
          mix(tokenHex(name), selected, tokenHex('admin-sheet'))
        ) < 4.5
    );
    // O azul do Acervo (4,28:1): sem a regra abaixo, o id da peça marcada não passaria.
    expect(failing).toContain('admin-section-archive');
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
