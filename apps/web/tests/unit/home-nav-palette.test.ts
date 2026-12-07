import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_SITE_COLORS, SITE_COLOR_KEYS } from '@gabi/catalog';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { defaultHomeNavItems, homeNavItems } from '../../src/lib/home-nav';
import { PIXEL_TRAIL_FALLBACK_COLOR } from '../../src/lib/pixel-trail';

/**
 * #702 — paleta do menu da Home: as seis cores lavadas da Gabi, uma por item, iguais aos tokens
 * `$color-nav-<chave>` de `packages/styles/_variables.scss`; o About usa o rosa do fundo da página
 * (`$color-bg-pink`), para não haver dois rosas, inclusive no rosa embutido na imagem da flor do
 * menu; letra preta legível sobre cada cor; e nenhuma cor antiga do menu nem o rosa antigo do About
 * sobra no código.
 *
 * #748 — a paleta virou o PADRÃO: o `site.json` pode trocar cada cor (campo `colors`), e o site lê a
 * cor em tempo de execução pela variável `--nav-<chave>`. Os itens do menu pintam o halo com a
 * variável, o `:root` (`styles/global.scss`) a declara com o token, e o `DEFAULT_SITE_COLORS` do
 * `@gabi/catalog` (o padrão do admin) tem os mesmos hex dos tokens.
 */

const repo = join(import.meta.dirname, '../../../..');
const read = (file: string): string => readFileSync(join(repo, file), 'utf8');

/** A paleta passada pelo dono (#702), na distribuição proposta pelo agente. */
const PALETTE = {
  about: '#ffc6f7', // rosa
  archive: '#d5d3e5', // lilás
  colagens: '#e8d1e6', // rosa lavado
  branding: '#ae90ba', // roxinho
  trabalhos: '#95b7b7', // verde escuro
  contato: '#bccacb', // verde clarinho
} as const;

/** As cores de antes da #702: as cinco da prancha (7.30), o pêssego do Colagens e o rosa do About. */
const OLD_COLORS = ['#f795e6', '#3795f0', '#ffb07c', '#f8e68a', '#92e8a9', '#4bf0f6', '#ffc6f8'];

/** Cada cor antiga em hex ou como tupla `r, g, b` de `rgb()`/`rgba()`, com ou sem espaços. */
const OLD_COLOR_PATTERNS = OLD_COLORS.map((hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
  return { hex, pattern: new RegExp(`${hex}|(?<!\\d)${r},\\s*${g},\\s*${b}(?!\\d)`, 'i') };
});

/** `$nome: valor;` de primeiro nível de `_variables.scss`, sem os comentários. */
const variables = new Map(
  [
    ...read('packages/styles/_variables.scss')
      .replace(/\/\/.*$/gm, '')
      .matchAll(/^\$([\w-]+)\s*:\s*([^;]+);/gm),
  ].map((match) => [match[1], match[2].trim()])
);

/** Valor de um token, seguindo os apelidos (`$color-nav-about: $color-bg-pink;`). */
function tokenValue(name: string): string {
  const value = variables.get(name);
  if (value === undefined) {
    throw new Error(`token $${name} não existe em _variables.scss`);
  }
  return value.startsWith('$') ? tokenValue(value.slice(1)) : value.toLowerCase();
}

function luminance(hex: string): number {
  const channel = (offset: number): number => {
    const c = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

/** Razão de contraste do WCAG 2.x. */
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Arquivos de código e estilo, recursivo, sem `node_modules` nem `dist`. */
function sourceFiles(dir: string): string[] {
  return readdirSync(join(repo, dir)).flatMap((name) => {
    const file = join(dir, name);
    if (statSync(join(repo, file)).isDirectory()) {
      return name === 'node_modules' || name === 'dist' ? [] : sourceFiles(file);
    }
    return /\.(ts|astro|scss|css|mjs|js)$/.test(name) ? [file] : [];
  });
}

describe('menu da Home: paleta da Gabi (#702)', () => {
  it('cada item pinta o halo com a variável da sua cor, nas duas línguas (#748)', () => {
    const vars = Object.keys(PALETTE).map((key) => `var(--nav-${key})`);
    for (const locale of ['pt', 'en'] as const) {
      expect(homeNavItems(locale).map((item) => item.haloColor)).toEqual(vars);
    }
    expect(defaultHomeNavItems.map((item) => item.href.slice(1))).toEqual(Object.keys(PALETTE));
  });

  it('as chaves do menu são as das cores do site.json, e o padrão do catálogo é a paleta', () => {
    expect([...SITE_COLOR_KEYS]).toEqual(Object.keys(PALETTE));
    expect(DEFAULT_SITE_COLORS).toEqual(PALETTE);
  });

  it('as seis cores são distintas', () => {
    expect(new Set(Object.values(PALETTE)).size).toBe(6);
  });

  it('a cor de cada item é o token `$color-nav-<chave>` do conjunto', () => {
    for (const [key, color] of Object.entries(PALETTE)) {
      expect(tokenValue(`color-nav-${key}`), key).toBe(color);
    }
  });

  it('o `<html>` declara cada `--nav-<chave>` com o token, e a bandeja segue o About (#748)', () => {
    const global = read('apps/web/src/styles/global.scss').replace(/\/\/.*$/gm, '');
    expect(global).toMatch(
      /@each \$key, \$color in \$nav-colors \{\s*--nav-#\{\$key\}: #\{\$color\};\s*\}/
    );
    expect(global).toContain('--colagens-tray: var(--nav-about);');
    const map = variables.get('nav-colors') ?? '';
    for (const key of Object.keys(PALETTE)) {
      expect(map, key).toContain(`${key}: $color-nav-${key}`);
    }
  });

  it('um rosa só: About, fundo do About, bandejas do /colagens, brilhinhos e flor', () => {
    expect(variables.get('color-nav-about')).toBe('$color-bg-pink');
    expect(tokenValue('color-bg-pink')).toBe(PALETTE.about);
    // Em tempo de execução, o rosa do conjunto é a cor do About (#748).
    expect(variables.get('color-pink')).toBe('var(--nav-about)');
    expect(variables.get('nav-drawer-halo-pink')).toBe('$color-pink');
    expect(variables.get('colagens-tray')).toBe('var(--colagens-tray)');
    expect(PIXEL_TRAIL_FALLBACK_COLOR).toBe(PALETTE.about);
    // Fundo de depuração do palco da Home (#352): a cor do About em tempo de execução (#748). O
    // contorno rosa da flor do menu (#355) saiu na #708.
    expect(read('apps/web/src/components/ui/CollageEditable/collage-home-persist.ts')).toContain(
      "background: 'var(--nav-about)'"
    );
    // O halo padrão do `HaloTitle` e a reserva do script também (#748).
    expect(read('apps/web/src/components/ui/HaloTitle/HaloTitle.styles.scss')).toContain(
      '--halo-color: var(--nav-about);'
    );
  });

  // A flor do site é a branca tingida pela cor do About desde a #748 (`nav-flower.test.ts`); as
  // WebP rosa saíram, e o PNG rosa continua a fonte da flor branca.
  it('a flor do menu (o PNG de origem) é pintada no mesmo rosa, ±2 por canal', async () => {
    const target = [1, 3, 5].map((i) => Number.parseInt(PALETTE.about.slice(i, i + 2), 16));
    const near = (rgb: number[]) => rgb.every((c, i) => Math.abs(c - target[i]) <= 2);
    for (const file of ['flor-menu.png']) {
      const { data, info } = await sharp(join(repo, 'apps/web/public/images', file))
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
      // Pixels rosa opacos: o miolo da flor, fora o contorno, as letras pretas e as bordas.
      const pinks: number[][] = [];
      for (let i = 0; i < data.length; i += info.channels) {
        const [r, g, b, a] = [data[i], data[i + 1], data[i + 2], data[i + 3]];
        if (a === 255 && r - g > 8 && b - g > 8 && g > 150) {
          pinks.push([r, g, b]);
        }
      }
      expect(pinks.length, file).toBeGreaterThan(1000);
      // A cor mais frequente (o preenchimento) é o rosa da paleta, ±2 por canal.
      const counts = new Map<string, number>();
      for (const rgb of pinks) {
        counts.set(rgb.join(), (counts.get(rgb.join()) ?? 0) + 1);
      }
      const [mode] = [...counts].sort((x, y) => y[1] - x[1])[0];
      expect(near(mode.split(',').map(Number)), `${file}: rosa mais frequente ${mode}`).toBe(true);
      // E a maior parte do miolo também; na flor antiga (`#ffc2f9`) quase nenhum pixel fica a ±2.
      const share = pinks.filter(near).length / pinks.length;
      expect(share, `${file}: fração do rosa em ${PALETTE.about} ±2`).toBeGreaterThanOrEqual(0.6);
    }
  });

  it('letra preta (#000 e #1a1a1a) com >= 4,5:1 sobre cada cor', () => {
    const ratios = Object.fromEntries(
      Object.entries(PALETTE).map(([key, color]) => [
        key,
        {
          black: Number(contrast('#000000', color).toFixed(2)),
          dark: Number(contrast(tokenValue('color-text-dark'), color).toFixed(2)),
        },
      ])
    );
    for (const [key, { black, dark }] of Object.entries(ratios)) {
      expect(black, key).toBeGreaterThanOrEqual(4.5);
      expect(dark, key).toBeGreaterThanOrEqual(4.5);
    }
    // Valores medidos (a fórmula do WCAG 2.x); o roxinho é o mais escuro.
    expect(ratios).toEqual({
      about: { black: 14.67, dark: 12.16 },
      archive: { black: 14.28, dark: 11.83 },
      colagens: { black: 14.69, dark: 12.18 },
      branding: { black: 7.5, dark: 6.21 },
      trabalhos: { black: 9.74, dark: 8.07 },
      contato: { black: 12.45, dark: 10.32 },
    });
  });

  it('nenhuma cor antiga do menu nem o rosa antigo do About sobra no site, no admin e nos tokens', () => {
    // A cor do `console.log` de diagnóstico da Home não é do site: fica fora.
    const allowed = new Set(['apps/web/src/lib/home-perf.ts']);
    const offenders = ['apps/web/src', 'apps/web/.storybook', 'apps/admin/src', 'packages/styles']
      .flatMap(sourceFiles)
      .filter((file) => !allowed.has(file))
      .flatMap((file) => {
        const text = read(file);
        return OLD_COLOR_PATTERNS.filter(({ pattern }) => pattern.test(text)).map(
          ({ hex }) => `${file}: ${hex}`
        );
      });
    expect(offenders).toEqual([]);
  });

  it('o site não usa o rosa fixo: todo rosa é a cor do About em tempo de execução (#748)', () => {
    // `$color-bg-pink` é só o padrão, para os tokens; no site vale `$color-pink` (`--nav-about`).
    const offenders = sourceFiles('apps/web/src').filter((file) =>
      read(file).includes('$color-bg-pink')
    );
    expect(offenders).toEqual([]);
  });

  it('a varredura pega a cor antiga em hex e em tupla de `rgb()`/`rgba()`', () => {
    const pink = OLD_COLOR_PATTERNS.find(({ hex }) => hex === '#ffc6f8')?.pattern as RegExp;
    expect(pink.test("value: '#FFC6F8'")).toBe(true);
    expect(pink.test('rgba(255, 198, 248, 0.95)')).toBe(true);
    expect(pink.test('rgb(255,198,248)')).toBe(true);
    expect(pink.test('rgb(255, 198, 247)')).toBe(false);
    expect(pink.test('rgb(1255, 198, 2480)')).toBe(false);
  });
});
