import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { compileString, type Importer } from 'sass';
import { describe, expect, it } from 'vitest';

/**
 * #472 — a folga do topo do Contato deriva da área reservada da flor do menu (`$nav-flower-reserve`,
 * #364), menos a compensação do card centrado: a posição visível de hoje (o `$gutter` + 96 px da
 * #266) não muda, e o Contato acompanha se a flor mudar de tamanho. Compila o `<style>` do
 * `Contato.astro` com o Sass, uma vez com os tokens de verdade e outra com a flor maior, e avalia a
 * folga de cima em larguras de tela.
 */

const repoRoot = resolve(import.meta.dirname, '../..');
const stylesDir = resolve(repoRoot, '../../packages/styles');
const contato = readFileSync(
  resolve(repoRoot, 'src/components/pages-content/Contato/Contato.astro'),
  'utf8'
);
const contatoScss = contato.match(/<style lang="scss">([\s\S]*?)<\/style>/)?.[1] ?? '';

/** Resolve `@gabi/styles` e os parciais dele em `packages/styles`, trocando o que `patch` pedir. */
function stylesImporter(patch: (name: string, source: string) => string): Importer {
  return {
    canonicalize(url) {
      const name = url === '@gabi/styles' ? 'index' : url.replace(/^gabi:\/\/\//, '');
      return /^[a-z-]+$/.test(name) ? new URL(`gabi:///${name}`) : null;
    },
    load(url) {
      const name = url.pathname.replace(/^\//, '');
      const source = readFileSync(resolve(stylesDir, `_${name}.scss`), 'utf8');
      return { contents: patch(name, source), syntax: 'scss' };
    },
  };
}

/** O primeiro valor do `padding` de `.contato-card` no CSS compilado. */
function compiledTopPadding(patch: (name: string, source: string) => string = (_, s) => s): string {
  const css = compileString(contatoScss, { importers: [stylesImporter(patch)] }).css;
  const padding = css.match(/\.contato-card \{[^}]*?\n\s*padding: ([^;]+);/)?.[1];
  if (!padding) {
    throw new Error('.contato-card sem padding no CSS compilado');
  }
  // Primeiro valor do atalho: até o primeiro espaço fora de parênteses.
  let depth = 0;
  for (let i = 0; i < padding.length; i++) {
    if (padding[i] === '(') {
      depth++;
    } else if (padding[i] === ')') {
      depth--;
    } else if (padding[i] === ' ' && depth === 0) {
      return padding.slice(0, i);
    }
  }
  return padding;
}

/** Avalia em px uma expressão com `calc`, `clamp`, px, vw e + − × ÷, numa tela de `width` px. */
function evaluatePx(expression: string, width: number): number {
  const tokens = expression.match(/\d*\.?\d+(?:px|vw)?|[a-z]+\(|[()+\-*/,]/g) ?? [];
  // Os tokens têm de cobrir a expressão inteira: uma unidade desconhecida (rem, %, vh) não pode sumir em silêncio.
  expect(tokens.join(''), `unidade ou caractere não suportado em ${expression}`).toBe(
    expression.replace(/\s+/g, '')
  );
  let pos = 0;
  const next = () => tokens[pos++];
  const args = (): number[] => {
    const values = [sum()];
    while (tokens[pos] === ',') {
      pos++;
      values.push(sum());
    }
    expect(next()).toBe(')');
    return values;
  };
  const atom = (): number => {
    const token = next();
    if (token === 'calc(' || token === '(') {
      return args()[0];
    }
    if (token === 'clamp(') {
      const [min, value, max] = args();
      return Math.min(Math.max(value, min), max);
    }
    if (token?.endsWith('vw')) {
      return (Number.parseFloat(token) * width) / 100;
    }
    if (token !== undefined && /^\d*\.?\d+(px)?$/.test(token)) {
      return Number.parseFloat(token);
    }
    throw new Error(`token inesperado ${token} em ${expression}`);
  };
  const product = (): number => {
    let value = atom();
    while (tokens[pos] === '*' || tokens[pos] === '/') {
      value = next() === '*' ? value * atom() : value / atom();
    }
    return value;
  };
  const sum = (): number => {
    let value = product();
    while (tokens[pos] === '+' || tokens[pos] === '-') {
      value = next() === '+' ? value + product() : value - product();
    }
    return value;
  };
  const value = sum();
  expect(pos, `sobrou texto em ${expression}`).toBe(tokens.length);
  return value;
}

/** `$gutter`: clamp(16px, 2vw, 32px). */
const gutter = (width: number) => Math.min(Math.max(0.02 * width, 16), 32);

/** As larguras do `nav-flower-clearance.spec.ts`, mais as pontas do `clamp` do `$gutter`. */
const WIDTHS = [320, 393, 768, 1024, 1280, 1600, 1920];

describe('Folga do topo do Contato derivada da área da flor (#472)', () => {
  it('fica onde estava desde a #266: $gutter + 96 px', () => {
    const top = compiledTopPadding();
    for (const width of WIDTHS) {
      expect(evaluatePx(top, width), `${top} em ${width}px`).toBeCloseTo(gutter(width) + 96, 6);
    }
  });

  it('acompanha o tamanho da flor: com o ícone 80 px maior, desce 80 px', () => {
    const bigFlower = compiledTopPadding((name, source) => {
      if (name !== 'variables') {
        return source;
      }
      const patched = source.replace(
        /\$nav-flower-icon-size:\s*120px;/,
        '$nav-flower-icon-size: 200px;'
      );
      expect(patched, 'o token do ícone da flor mudou de forma').not.toBe(source);
      return patched;
    });
    for (const width of WIDTHS) {
      expect(evaluatePx(bigFlower, width), `${bigFlower} em ${width}px`).toBeCloseTo(
        gutter(width) + 96 + 80,
        6
      );
    }
  });
});
