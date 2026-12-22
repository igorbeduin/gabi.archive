import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  HOME_MENU_FIT,
  HOME_PORTRAIT_MEDIA,
  HOME_PORTRAIT_STAGE,
  HOME_STAGE,
  homeImageSizes,
} from '../../src/components/pages-content/Home/components/HomeSection/home-fit';
import { HOME_OPENING_FILL } from '../../src/components/pages-content/Home/components/HomeSection/home-state';
import {
  HOME_COLLAGE_DEFAULT_ITEMS,
  HOME_SECTION_DEFAULTS,
} from '../../src/components/ui/CollageEditable/collage-home-persist';

// Guarda do `sizes` das imagens da Home (#481, sobre a #390 e a #546). O `sizes` diz ao navegador a
// largura CSS da imagem, e ele dá a cada candidato do `srcset` a densidade
// `largura do arquivo / sizes` para escolher pelo DPR. Se o `sizes` ficar menor que a largura CSS
// de verdade, o navegador acha a variante de 1x mais densa do que ela sai na tela, e ela sai
// esticada (no retrato, a imagem LCP). Para cada peça, o teste recalcula a maior largura CSS que a
// imagem pode ter em cada janela e exige `sizes ≥ largura` em todas. A garantia é essa: a
// densidade que o navegador usa nunca é maior que a real, em qualquer DPR (qual candidato ele
// escolhe para cada DPR continua sendo regra do navegador).
//
// O que entra na conta, cada um lido da sua fonte (mudou um, o teste refaz a conta):
// - a largura da peça em px de desenho: o `width` do bloco da peça no `CollageEditable.styles.scss`,
//   vezes o `calc(a / b * 100%)` do `img` quando a imagem passa da peça (o quadro da estrelinha);
// - a escala própria da peça em `HOME_COLLAGE_DEFAULT_ITEMS` (o giro não muda a largura que a
//   imagem precisa, só a caixa na tela);
// - o quadro: as seções padrão (`HOME_SECTION_DEFAULTS`), largura do stage × soma das alturas. A
//   escala da Home é centrada e mede uma caixa de pelo menos esse tamanho, então no estado "menu"
//   nunca passa de `HOME_MENU_FIT × min(1, janela / quadro)`; o limite da caixa girada (#447) só a
//   diminui. Na abertura (#705), a colagem (`stage`) vai a `HOME_OPENING_FILL` da tela, sem teto: o
//   maior dos dois estados;
// - o `sizes` escrito no componente (literal ou `homeImageSizes(<conta>)`). A conta escrita à mão
//   também tem de bater com a largura do SCSS, para as duas não se separarem.
//
// Fora da conta, como na premissa de `homeImageSizes`: layouts editados no debug (localStorage do
// próprio navegador). O site não lê composição da Home do R2: os visitantes veem o padrão.

const webRoot = resolve(import.meta.dirname, '../..');
const SCSS_PATH = 'src/components/ui/CollageEditable/CollageEditable.styles.scss';
const COMPONENTS = 'src/components/pages-content/Home/components';

/** Peça da colagem → componente com a imagem e bloco da peça no SCSS. */
const PIECES = [
  {
    id: 'main',
    component: `${COMPONENTS}/CenterPortraitGif/CenterPortraitGif.astro`,
    selector: '.collage__main-img.collage-editable',
  },
  {
    id: 'g',
    component: `${COMPONENTS}/PearlWordmark/PearlWordmark.astro`,
    selector: '.collage__g-img.collage-editable',
  },
  {
    id: 'star-right-gif',
    component: `${COMPONENTS}/RightGifStar/RightGifStar.astro`,
    selector: '.collage__star.collage__star--right-gif.collage-editable',
  },
  {
    id: 'chaveiro',
    component: `${COMPONENTS}/StarKeychain/StarKeychain.astro`,
    selector: '.collage__chaveiro.collage-editable',
  },
  // A estrela dos rótulos (#706): a largura vem da variável `--starred-label-star-width` da peça.
  {
    id: 'text-designer',
    component: `${COMPONENTS}/GraphicDesigner/GraphicDesigner.astro`,
    selector: '.collage__text--designer.collage-editable',
    widthVar: '--starred-label-star-width',
  },
  {
    id: 'text-artista',
    component: `${COMPONENTS}/MultimediaArtist/MultimediaArtist.astro`,
    selector: '.collage__text--artista.collage-editable',
    widthVar: '--starred-label-star-width',
  },
] as const;

type Piece = (typeof PIECES)[number];

const read = (path: string) => readFileSync(resolve(webRoot, path), 'utf8');

/** Conta só com números, `*`, `/` e parênteses (o argumento de `homeImageSizes`). */
function arithmetic(source: string): number {
  const tokens = source.match(/\d+(?:\.\d+)?|\S/g) ?? [];
  let at = 0;
  const product = (): number => {
    let value = factor();
    while (tokens[at] === '*' || tokens[at] === '/') {
      value = tokens[at++] === '*' ? value * factor() : value / factor();
    }
    return value;
  };
  const factor = (): number => {
    const token = tokens[at++];
    if (token === '(') {
      const value = product();
      if (tokens[at++] !== ')') {
        throw new Error(`parêntese sem par em "${source}"`);
      }
      return value;
    }
    if (token === undefined || !/^\d/.test(token)) {
      throw new Error(`conta não suportada: "${source}"`);
    }
    return Number(token);
  };
  const value = product();
  if (at !== tokens.length) {
    throw new Error(`conta não suportada: "${source}"`);
  }
  return value;
}

/** O `sizes` do componente: `sizes="..."` ou uma única chamada `homeImageSizes(<conta>)`. */
function componentSizes(path: string): { sizes: string; width?: number } {
  const text = read(path);
  const literal = /\bsizes="([^"]+)"/.exec(text);
  const calls = text.split('homeImageSizes(').length - 1;
  if (literal && calls === 0) {
    return { sizes: literal[1] };
  }
  const start = text.search(/\bsizes(?:=\{|:\s*)homeImageSizes\(/);
  if (literal || calls !== 1 || start < 0) {
    throw new Error(`${path}: esperava um único sizes, literal ou homeImageSizes(...)`);
  }
  const open = text.indexOf('(', start);
  let depth = 0;
  let end = open;
  for (; end < text.length; end++) {
    if (text[end] === '(') {
      depth++;
    }
    if (text[end] === ')' && --depth === 0) {
      break;
    }
  }
  const width = arithmetic(text.slice(open + 1, end));
  return { sizes: homeImageSizes(width), width };
}

/** Corpo `{ ... }` da regra cujo seletor é só `selector` (fora de listas `a, b {`). */
function scssBlock(scss: string, selector: string): string {
  let from = 0;
  for (;;) {
    const at = scss.indexOf(`\n${selector} {`, from);
    if (at < 0) {
      throw new Error(`regra ${selector} não encontrada em ${SCSS_PATH}`);
    }
    from = at + 1;
    if (scss.slice(0, at).trimEnd().endsWith(',')) {
      continue;
    }
    const open = scss.indexOf('{', at);
    let depth = 0;
    for (let i = open; i < scss.length; i++) {
      if (scss[i] === '{') {
        depth++;
      }
      if (scss[i] === '}' && --depth === 0) {
        return scss.slice(open + 1, i);
      }
    }
  }
}

/**
 * Largura da imagem em px de desenho: o `width` da peça, vezes o `calc` do `img` se houver; ou,
 * com `widthVar`, o valor em px dessa variável no bloco da peça (a estrela dos rótulos, #706).
 */
function scssImageWidth(selector: string, widthVar?: string): number {
  const scss = read(SCSS_PATH).replace(/\/\/.*$/gm, '');
  const block = scssBlock(scss, selector);
  // Só as declarações do próprio bloco: os blocos aninhados (até dois níveis) somem.
  const own = block.replace(/\{(?:[^{}]|\{[^{}]*\})*\}/g, '{}');
  if (widthVar) {
    const custom = new RegExp(`^\\s*${widthVar}:\\s*([\\d.]+)px;`, 'm').exec(own);
    if (!custom) {
      throw new Error(`${widthVar} em px da peça ${selector} não encontrado`);
    }
    return Number(custom[1]);
  }
  const piece = /^\s*width:\s*([\d.]+)px;/m.exec(own);
  if (!piece) {
    throw new Error(`width em px da peça ${selector} não encontrado`);
  }
  const img = /(?:^|\n)\s*img\s*\{[^}]*?\bwidth:\s*calc\(([\d.\s/*()]+?)\s*\*\s*100%\)/.exec(block);
  return Number(piece[1]) * (img ? arithmetic(img[1]) : 1);
}

/**
 * Valor em px de um `sizes` com ramos opcionais de media query (suporta `HOME_PORTRAIT_MEDIA`)
 * seguidos de `min(a px, b vw, c vh)` (ou um termo só) numa janela `w × h`.
 */
function evaluateSizes(sizes: string, w: number, h: number): number {
  const portraitPrefix = `${HOME_PORTRAIT_MEDIA} `;
  let active = sizes.trim();
  if (active.startsWith(portraitPrefix)) {
    const rest = active.slice(portraitPrefix.length);
    const splitAt = findTopLevelComma(rest);
    if (splitAt < 0) {
      throw new Error(`sizes retrato sem fallback desktop: "${sizes}"`);
    }
    const isPortraitMobile = w <= 768 && h >= w;
    active = (isPortraitMobile ? rest.slice(0, splitAt) : rest.slice(splitAt + 1)).trim();
  }
  const inner = /^min\((.+)\)$/.exec(active)?.[1] ?? active;
  const terms = inner.split(',').map((term) => {
    const match = /^\s*([\d.]+)(px|vw|vh)\s*$/.exec(term);
    if (!match) {
      throw new Error(`termo do sizes não suportado: "${term}" em "${sizes}"`);
    }
    const value = Number(match[1]);
    if (match[2] === 'px') {
      return value;
    }
    return (value / 100) * (match[2] === 'vw' ? w : h);
  });
  return Math.min(...terms);
}

/** Posição da primeira vírgula fora de parênteses (separa itens de uma lista `sizes`). */
function findTopLevelComma(source: string): number {
  let depth = 0;
  for (let i = 0; i < source.length; i++) {
    if (source[i] === '(') {
      depth++;
    } else if (source[i] === ')') {
      depth--;
    } else if (source[i] === ',' && depth === 0) {
      return i;
    }
  }
  return -1;
}

const stage = {
  width: HOME_SECTION_DEFAULTS.stage.width ?? 0,
  height: HOME_SECTION_DEFAULTS.stage.height,
};

const frame = {
  width: HOME_SECTION_DEFAULTS.stage.width ?? 0,
  height: Object.values(HOME_SECTION_DEFAULTS).reduce((sum, section) => sum + section.height, 0),
};

/** A variável da largura da imagem, quando a peça tem uma (as estrelas dos rótulos). */
const pieceWidthVar = (piece: Piece): string | undefined =>
  'widthVar' in piece ? piece.widthVar : undefined;

const ownScale = (piece: Piece) => HOME_COLLAGE_DEFAULT_ITEMS[piece.id]?.scale ?? 1;

/**
 * Maior largura CSS da imagem na janela `w × h` (sem o arredondamento para baixo da escala), no
 * maior dos dois estados da Home (#705): o menu, a escala que cabe vezes `HOME_MENU_FIT`, ou a
 * abertura, a colagem (`stage`) a `HOME_OPENING_FILL` da tela no eixo que limita, sem teto.
 */
function maxCssWidth(imageWidth: number, scale: number, w: number, h: number): number {
  if (w <= 768 && h >= w) {
    // No celular retrato (#894 opção C), o palco retrato (`HOME_PORTRAIT_STAGE`) vai até
    // `HOME_OPENING_FILL` da tela na abertura (sempre ≥ escala no estado "menu").
    const portraitOpening =
      HOME_OPENING_FILL * Math.min(w / HOME_PORTRAIT_STAGE.width, h / HOME_PORTRAIT_STAGE.height);
    return imageWidth * scale * portraitOpening;
  }
  const menu = HOME_MENU_FIT * Math.min(1, w / frame.width, h / frame.height);
  const opening = HOME_OPENING_FILL * Math.min(w / stage.width, h / stage.height);
  return imageWidth * scale * Math.max(menu, opening);
}

/** Janelas comuns (celular, tablet, notebook, desktop, 4K) e uma varredura de 20 em 20 px. */
function viewports(): [number, number][] {
  const list: [number, number][] = [
    [360, 640],
    [390, 844],
    [768, 1024],
    [1024, 768],
    [1280, 657],
    [1280, 720],
    [1366, 650],
    [1440, 900],
    [1920, 1080],
    [2560, 1440],
    [3840, 2160],
  ];
  for (let w = 320; w <= 3840; w += 20) {
    for (let h = 480; h <= 2160; h += 20) {
      list.push([w, h]);
    }
  }
  return list;
}

function astroFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      return astroFiles(full);
    }
    return entry.name.endsWith('.astro') ? [full] : [];
  });
}

describe('sizes das imagens da Home (#481)', () => {
  it('a colagem que o sizes usa (HOME_STAGE) é a padrão (#705)', () => {
    expect(HOME_STAGE).toEqual(stage);
  });

  it('a tabela cobre todo componente que chama homeImageSizes', () => {
    const callers = astroFiles(resolve(webRoot, 'src'))
      .filter((file) => readFileSync(file, 'utf8').includes('homeImageSizes('))
      .map((file) => relative(webRoot, file))
      .sort();
    expect(callers).toEqual(PIECES.map((piece) => piece.component).sort());
    for (const piece of PIECES) {
      expect(HOME_COLLAGE_DEFAULT_ITEMS[piece.id], piece.id).toBeDefined();
    }
    expect(frame.width).toBeGreaterThan(0);
    expect(frame.height).toBeGreaterThan(0);
  });

  it.each(PIECES)('$id: a largura escrita no componente é a do SCSS', (piece) => {
    const { width } = componentSizes(piece.component);
    expect(width, `${piece.component} deveria usar homeImageSizes`).toBeDefined();
    expect(width, piece.component).toBeCloseTo(
      scssImageWidth(piece.selector, pieceWidthVar(piece)),
      2
    );
  });

  it.each(PIECES)('$id: o sizes nunca fica abaixo da largura CSS, em nenhuma janela', (piece) => {
    const { sizes } = componentSizes(piece.component);
    const imageWidth = scssImageWidth(piece.selector, pieceWidthVar(piece));
    const scale = ownScale(piece);
    const under = viewports()
      .map(([w, h]) => ({
        viewport: `${w}×${h}`,
        sizes: evaluateSizes(sizes, w, h),
        image: maxCssWidth(imageWidth, scale, w, h),
      }))
      // Folga de 1e-6 px só para o ponto flutuante: 540 / 1080 dá 50vh exatos.
      .filter((row) => row.sizes < row.image - 1e-6);
    expect(under.slice(0, 5), `${piece.id}: sizes="${sizes}" subestima a imagem`).toEqual([]);
  });
});
