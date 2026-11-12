import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * #378 / #372 — guarda de contraste do tema claro do admin. Lê os tokens de
 * `_admin-tokens.scss` (e, por eles, os de `packages/styles/_variables.scss`) e as regras de
 * `dashboard.scss` e `admin-global.scss`, e mede pela fórmula do WCAG 2.x cada cor de texto
 * contra o fundo em que ela pode cair. Texto: >= 4,5:1. Borda de campo: >= 3:1.
 */

const here = path.dirname(fileURLToPath(import.meta.url));
const adminSrc = path.resolve(here, '../../src');
const stylesDir = path.join(adminSrc, 'styles');
const sharedVariables = path.resolve(here, '../../../../packages/styles/_variables.scss');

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
}

/** Blocos de declaração (os mais internos), com o seletor; `@media` só embrulha. */
function rules(scss: string): Rule[] {
  const out: Rule[] = [];
  const re = /([^{};]+)\{([^{}]*)\}/g;
  for (const match of stripComments(scss).matchAll(re)) {
    const props = new Map<string, string>();
    for (const decl of match[2].split(';')) {
      const i = decl.indexOf(':');
      if (i > 0) {
        props.set(decl.slice(0, i).trim(), decl.slice(i + 1).trim());
      }
    }
    out.push({ selector: match[1].trim(), props });
  }
  return out;
}

const SHEETS = ['dashboard.scss', 'admin-global.scss'];
const sheetRules = SHEETS.flatMap((file) =>
  rules(read(path.join(stylesDir, file))).map((rule) => ({ ...rule, file }))
);

/** Superfícies onde um texto sem fundo próprio pode cair. */
const SURFACES = ['admin-bg', 'admin-sheet', 'admin-selection', 'admin-row-selected'];

const tokenOf = (value: string | undefined): string | null =>
  value?.match(/^\$(admin-[\w-]+)$/)?.[1] ?? null;

describe('tema claro do admin: contraste (#378)', () => {
  it('a fórmula bate com os valores conhecidos', () => {
    expect(contrast('#ffffff', '#e8528a')).toBeCloseTo(3.5, 1);
    expect(contrast('#1a1a1a', '#e8528a')).toBeCloseTo(4.98, 1);
  });

  it('as folhas do admin só usam tokens de cor, nunca hex, rgb ou os tokens do tema escuro', () => {
    const offenders: string[] = [];
    for (const file of SHEETS) {
      const body = stripComments(read(path.join(stylesDir, file)));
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

  it('o Salvar (.board__btn--primary) tem texto com >= 4,5:1 sobre o rosa (#372)', () => {
    const primary = sheetRules.find((rule) => rule.selector === '.board__btn--primary');
    expect(primary).toBeDefined();
    const fg = tokenOf(primary?.props.get('color'));
    const bg = tokenOf(primary?.props.get('background'));
    expect(fg).not.toBeNull();
    expect(bg).toBe('admin-accent');
    expect(contrast(tokenHex(fg as string), tokenHex(bg as string))).toBeGreaterThanOrEqual(4.5);
  });

  it('todo texto do admin fica com >= 4,5:1 contra o fundo em que cai', () => {
    const textRules = sheetRules.filter((rule) => {
      const color = rule.props.get('color');
      return color !== undefined && color !== 'inherit';
    });
    const notTokens = textRules
      .filter((rule) => !tokenOf(rule.props.get('color')))
      .map((rule) => `${rule.file} ${rule.selector}: ${rule.props.get('color')}`);
    expect(notTokens).toEqual([]);

    // Bloco com fundo próprio: o par dele. Sem fundo: qualquer superfície do admin.
    const pairs = textRules.flatMap((rule) => {
      const fg = tokenOf(rule.props.get('color')) as string;
      const ownBg = tokenOf(rule.props.get('background'));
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

  it('o rosa da marca nunca é cor de texto (texto rosa é $admin-text-pink)', () => {
    const asText = sheetRules.filter((rule) => rule.props.get('color') === '$admin-accent');
    expect(asText.map((rule) => rule.selector)).toEqual([]);
    expect(contrast(tokenHex('admin-text-pink'), tokenHex('admin-sheet'))).toBeGreaterThanOrEqual(
      7
    );
  });

  it('a borda de campo tem >= 3:1 contra a folha e o fundo', () => {
    for (const bg of ['admin-sheet', 'admin-bg']) {
      expect(contrast(tokenHex('admin-border-field'), tokenHex(bg))).toBeGreaterThanOrEqual(3);
    }
  });

  it('o admin não altera nenhum token compartilhado: só lê `packages/styles`', () => {
    expect(tokenHex('admin-accent')).toBe('#e8528a');
    expect(tokenHex('admin-bg')).toBe('#f2f2f2');
    expect(tokenHex('admin-text')).toBe('#1a1a1a');
  });
});
