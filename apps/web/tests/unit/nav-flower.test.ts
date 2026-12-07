import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { FLOWER_IMAGE } from '../../src/lib/nav-flower';

/**
 * #708 — a flor do menu é sempre preenchida, sem borda e com a letra preta, na cor do menu da
 * página: a do halo do `NavDrawer` (#628), branca no fundo do About e a cor do About nas outras. As
 * flores só de contorno da #355 (About, 404) e da #627 (Contato) saíram.
 *
 * #748 — a cor do About vem do `site.json`. A imagem passou a ser uma só, a flor branca, e um filtro
 * SVG por cor a multiplica pela cor do halo do menu: `nav-flower-tint-pink` (a cor do About, em
 * tempo de execução) e `nav-flower-tint-white` (o branco do site, no fundo do About).
 */

const repo = join(import.meta.dirname, '../../../..');
const read = (file: string): string => readFileSync(join(repo, file), 'utf8');
const publicImages = join(repo, 'apps/web/public/images');
const noComments = (text: string) => text.replace(/\/\/.*$/gm, '');

/** Valor de um token de `_variables.scss`, seguindo os apelidos. */
function tokenValue(name: string): string {
  const source = noComments(read('packages/styles/_variables.scss'));
  const value = source.match(new RegExp(`^\\$${name}\\s*:\\s*([^;]+);`, 'm'))?.[1].trim();
  if (value === undefined) {
    throw new Error(`token $${name} não existe em _variables.scss`);
  }
  return value.startsWith('$') ? tokenValue(value.slice(1)) : value.toLowerCase();
}

/**
 * Pixels opacos e claros (o preenchimento, fora as letras pretas e as bordas) e o alfa de um arquivo
 * de `public/images`; com `width`, redimensionado pela receita do `HOME-PERF.md` (lanczos3).
 */
async function flowerPixels(file: string, width?: number) {
  const image = sharp(join(publicImages, file));
  const { data, info } = await (width ? image.resize({ width, kernel: 'lanczos3' }) : image)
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

const navMenu = () => read('apps/web/src/components/ui/NavMenu/NavMenu.astro');

describe('flor do menu tingida pela cor do halo (#708, #748)', () => {
  it('o About e o Contato têm os fundos que a regra espera', () => {
    expect(read('apps/web/src/pages/about.astro')).toMatch(/bgColor="pink"/);
    expect(read('apps/web/src/pages/contato.astro')).toMatch(/bgColor="black"/);
  });

  it('a flor é uma imagem só, a branca, sem o filtro de contorno nem a troca de arquivo', () => {
    expect(FLOWER_IMAGE.srcset).toBe(
      '/images/flor-menu-tinta-120.webp 120w, /images/flor-menu-tinta-240.webp 240w'
    );
    const source = navMenu();
    expect(source).toContain('srcset={FLOWER_IMAGE.srcset}');
    expect(source).not.toMatch(/nav-flower-outline|outline-(dark|light|pink)|FLOWER_IMAGES/);
  });

  it('um filtro por cor multiplica a flor pela cor (feFlood × SourceGraphic, k1 = 1)', () => {
    const source = navMenu();
    for (const tone of ['pink', 'white']) {
      expect(source).toContain(
        `<filter id="nav-flower-tint-${tone}" color-interpolation-filters="sRGB">`
      );
    }
    const composite =
      '<feComposite in="SourceGraphic" in2="fill" operator="arithmetic" k1="1"></feComposite>';
    expect(source.split(composite)).toHaveLength(3);
  });

  it('a cor de cada filtro é a do halo do menu: a do About e o branco do site', () => {
    const source = noComments(navMenu());
    expect(source).toMatch(/\.nav-trigger__tint-pink \{\s*flood-color: \$nav-drawer-halo-pink;/);
    expect(tokenValue('nav-drawer-halo-pink')).toBe('var(--nav-about)');
    // O branco é fixo: em atributo, o mesmo hex do token (orçamento de CSS).
    expect(source).toContain(`<feFlood flood-color="${tokenValue('nav-drawer-halo-white')}"`);
    expect(tokenValue('nav-drawer-halo-white')).toBe('#f2f2f2');
  });

  it('o filtro branco só no fundo do About, como o halo dos itens do menu (NavDrawer)', () => {
    const source = noComments(navMenu());
    expect(source).toMatch(
      /filter: url\('#nav-flower-tint-pink'\);\s*:global\(body\[data-bg-color='pink'\]\) & \{\s*filter: url\('#nav-flower-tint-white'\);/
    );
    const drawer = noComments(read('apps/web/src/components/ui/NavDrawer/NavDrawer.styles.scss'));
    expect(drawer).toMatch(
      /\.nav-drawer__link \.halo-title \{\s*--halo-color: #\{\$nav-drawer-halo-pink\};/
    );
    expect(drawer).toMatch(
      /body\[data-bg-color='pink'\] \.nav-drawer__link \.halo-title \{\s*--halo-color: #\{\$nav-drawer-halo-white\};/
    );
  });
});

describe('imagem da flor branca (#748)', () => {
  it('é preenchida em branco puro, para o filtro dar a cor exata', async () => {
    for (const file of FLOWER_IMAGE.srcset.match(/flor-menu[\w-]*\.webp/g) ?? []) {
      const { fill } = await flowerPixels(file);
      expect(fill.length, file).toBeGreaterThan(1000);
      const white = fill.filter((rgb) => rgb.every((c) => c >= 252));
      expect(white.length / fill.length, `${file}: fração em #ffffff`).toBeGreaterThanOrEqual(0.6);
    }
  });

  it('é o mesmo desenho do `flor-menu.png` reduzido: mesmo tamanho e mesmo alfa', async () => {
    for (const width of [120, 240]) {
      const pink = await flowerPixels('flor-menu.png', width);
      const white = await flowerPixels(`flor-menu-tinta-${width}.webp`);
      expect([white.width, white.height]).toEqual([pink.width, pink.height]);
      const diff = white.alpha.filter((a, i) => Math.abs(a - pink.alpha[i]) > 8).length;
      expect(diff / pink.alpha.length, `alfa diferente em ${width}`).toBeLessThan(0.01);
    }
  });
});
