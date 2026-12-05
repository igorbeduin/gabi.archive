import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { FLOWER_IMAGES, flowerFill } from '../../src/lib/nav-flower';

/**
 * #708 — a flor do menu é sempre preenchida, sem borda e com a letra preta, na cor do menu da
 * página: a do halo do `NavDrawer` (#628), branca no rosa do About e rosa nas outras. As flores só
 * de contorno da #355 (About, 404) e da #627 (Contato) saíram.
 */

const repo = join(import.meta.dirname, '../../../..');
const read = (file: string): string => readFileSync(join(repo, file), 'utf8');
const publicImages = join(repo, 'apps/web/public/images');

/** Valor de um token de `_variables.scss`, seguindo os apelidos. */
function tokenValue(name: string): string {
  const source = read('packages/styles/_variables.scss').replace(/\/\/.*$/gm, '');
  const value = source.match(new RegExp(`^\\$${name}\\s*:\\s*([^;]+);`, 'm'))?.[1].trim();
  if (value === undefined) {
    throw new Error(`token $${name} não existe em _variables.scss`);
  }
  return value.startsWith('$') ? tokenValue(value.slice(1)) : value.toLowerCase();
}

const rgbOf = (hex: string) => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));

/** Pixels opacos e claros (o preenchimento, fora as letras pretas e as bordas) e o alfa. */
async function flowerPixels(file: string) {
  const { data, info } = await sharp(join(publicImages, file))
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const fill: number[][] = [];
  const alpha: number[] = [];
  for (let i = 0; i < data.length; i += info.channels) {
    alpha.push(data[i + 3]);
    if (data[i + 3] === 255 && data[i] + data[i + 1] + data[i + 2] > 450) {
      fill.push([data[i], data[i + 1], data[i + 2]]);
    }
  }
  return { fill, alpha, width: info.width, height: info.height };
}

describe('flowerFill (#708)', () => {
  it('branca no rosa do About, rosa no claro, no preto do Contato e no quase-preto da 404', () => {
    expect(flowerFill('pink')).toBe('white');
    expect(flowerFill('light')).toBe('pink');
    expect(flowerFill('black')).toBe('pink');
    expect(flowerFill('dark')).toBe('pink');
    expect(flowerFill(undefined)).toBe('pink');
  });

  it('o About e o Contato têm os fundos que a regra espera', () => {
    expect(read('apps/web/src/pages/about.astro')).toMatch(/bgColor="pink"/);
    expect(read('apps/web/src/pages/contato.astro')).toMatch(/bgColor="black"/);
  });

  it('o NavMenu usa as imagens da cor e não tem mais o filtro de contorno', () => {
    const navMenu = read('apps/web/src/components/ui/NavMenu/NavMenu.astro');
    expect(navMenu).toContain('FLOWER_IMAGES[fill].srcset');
    expect(navMenu).not.toMatch(/nav-flower-outline|outline-(dark|light|pink)|<filter/);
  });
});

/**
 * O halo dos itens do menu em cada fundo, lido do `NavDrawer.styles.scss` (#628): o token de
 * `--halo-color` da regra `body[data-bg-color='X'] .nav-drawer__link .halo-title` ou, sem ela, da
 * regra geral `.nav-drawer__link .halo-title`. O item atual (`--current`) tem a cor invertida e fica
 * de fora. Devolve o nome do token, ex.: `nav-drawer-halo-pink`.
 */
function drawerHaloToken(bgColor: string): string {
  const scss = read('apps/web/src/components/ui/NavDrawer/NavDrawer.styles.scss').replace(
    /\/\/.*$/gm,
    ''
  );
  const tokenOf = (selector: string): string | undefined => {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // O corpo da regra vai até a `}` que fecha, pulando as interpolações `#{…}`.
    const body = scss.match(
      new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{((?:[^{}]|#\\{[^}]*\\})*)\\}`, 'm')
    )?.[1];
    return body?.match(/--halo-color:\s*#\{\$([\w-]+)\}/)?.[1];
  };
  const token =
    tokenOf(`body[data-bg-color='${bgColor}'] .nav-drawer__link .halo-title`) ??
    tokenOf('.nav-drawer__link .halo-title');
  if (token === undefined) {
    throw new Error(`sem halo do menu para o fundo ${bgColor} no NavDrawer.styles.scss`);
  }
  return token;
}

describe('fonte única: a flor segue o halo do menu do NavDrawer (#708)', () => {
  for (const bgColor of ['light', 'dark', 'black', 'pink']) {
    it(`no fundo ${bgColor}, a flor tem a cor do halo dos itens do menu`, () => {
      expect(`nav-drawer-halo-${flowerFill(bgColor)}`).toBe(drawerHaloToken(bgColor));
    });
  }
});

describe('imagens da flor em cada cor (#708)', () => {
  const COLORS = {
    pink: tokenValue('nav-drawer-halo-pink'),
    white: tokenValue('nav-drawer-halo-white'),
  } as const;

  for (const [fill, color] of Object.entries(COLORS) as [keyof typeof COLORS, string][]) {
    it(`a flor ${fill} é preenchida no halo do menu (${color}), ±3 por canal`, async () => {
      const target = rgbOf(color);
      for (const file of FLOWER_IMAGES[fill].srcset.match(/flor-menu[\w-]*\.webp/g) ?? []) {
        const { fill: pixels } = await flowerPixels(file);
        expect(pixels.length, file).toBeGreaterThan(1000);
        const near = pixels.filter((rgb) => rgb.every((c, i) => Math.abs(c - target[i]) <= 3));
        expect(near.length / pixels.length, `${file}: fração em ${color}`).toBeGreaterThanOrEqual(
          0.6
        );
      }
    });
  }

  it('a branca é o mesmo desenho da rosa: mesmo tamanho e mesmo alfa', async () => {
    for (const width of [120, 240]) {
      const pink = await flowerPixels(`flor-menu-${width}.webp`);
      const white = await flowerPixels(`flor-menu-branca-${width}.webp`);
      expect([white.width, white.height]).toEqual([pink.width, pink.height]);
      const diff = white.alpha.filter((a, i) => Math.abs(a - pink.alpha[i]) > 8).length;
      expect(diff / pink.alpha.length, `alfa diferente em ${width}`).toBeLessThan(0.01);
    }
  });
});
