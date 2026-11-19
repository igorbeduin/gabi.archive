import { describe, expect, it } from 'vitest';
import {
  computeHomeFitScale,
  HOME_FIT_FACTOR,
  HOME_FRAME,
  HOME_SCALE_VAR,
  homeScaleFor,
  homeScaleOf,
  presentHomeScale,
} from '../../src/components/pages-content/Home/components/HomeSection/home-fit';
import { collageScale } from '../../src/components/ui/CollageEditable/collage-editable';

/** Conteúdo centrado no shell, como o `justify-content: center` do `.home-shell`. */
function centered(width: number, height: number, shellW: number, shellH: number) {
  return {
    top: (shellH - height) / 2,
    bottom: (shellH + height) / 2,
    left: (shellW - width) / 2,
    right: (shellW + width) / 2,
  };
}

describe('computeHomeFitScale (#330)', () => {
  it('não passa de 1 quando o conteúdo cabe', () => {
    expect(computeHomeFitScale(centered(1280, 860, 1920, 1080), 1920, 1080)).toBe(1);
  });

  it('encolhe pela altura em janela de notebook', () => {
    const scale = computeHomeFitScale(centered(1280, 860, 1280, 657), 1280, 657);
    expect(scale).toBeLessThanOrEqual(657 / 860);
    expect(scale).toBeGreaterThan(657 / 860 - 0.002);
  });

  it('encolhe pela largura quando o stage é mais largo que o shell', () => {
    const scale = computeHomeFitScale(centered(1280, 400, 1000, 900), 1000, 900);
    expect(scale).toBeLessThanOrEqual(1000 / 1280);
  });

  it('considera o deslocamento Y das seções (conteúdo fora do centro)', () => {
    // 600 px de conteúdo num shell de 600, mas empurrado 100 px para cima.
    const scale = computeHomeFitScale({ top: -100, bottom: 500, left: 0, right: 100 }, 100, 600);
    // Topo: cy / (cy - top) = 300 / 400.
    expect(scale).toBe(0.75);
  });

  it('shell sem tamanho não escala', () => {
    expect(computeHomeFitScale({ top: -50, bottom: 50, left: 0, right: 10 }, 0, 0)).toBe(1);
  });
});

describe('homeScaleOf', () => {
  it('lê a escala do shell e cai em 1 fora dele', () => {
    const shell = document.createElement('div');
    shell.dataset.homeSections = '';
    const child = document.createElement('span');
    shell.appendChild(child);
    expect(homeScaleOf(child)).toBe(1);
    shell.style.setProperty(HOME_SCALE_VAR, '0.8');
    expect(homeScaleOf(child)).toBe(0.8);
    expect(homeScaleOf(document.createElement('span'))).toBe(1);
  });
});

describe('collageScale', () => {
  it('px de tela por px de layout; 1 sem layout', () => {
    const collage = document.createElement('div');
    expect(collageScale(collage)).toBe(1);
    Object.defineProperty(collage, 'offsetWidth', { value: 1280 });
    collage.getBoundingClientRect = () => ({ width: 960 }) as DOMRect;
    expect(collageScale(collage)).toBe(0.75);
  });
});

describe('presentHomeScale (#375)', () => {
  it('apresenta a composição a 85% da escala que cabe na janela', () => {
    expect(HOME_FIT_FACTOR).toBe(0.85);
    expect(presentHomeScale(1)).toBe(0.85);
    expect(presentHomeScale(0.607)).toBe(0.515);
    expect(presentHomeScale(0.1)).toBe(0.085);
  });

  it('arredonda para baixo em milésimos, sem perder um milésimo por ponto flutuante', () => {
    expect(presentHomeScale(0.6)).toBe(0.51);
    expect(presentHomeScale(0.2)).toBe(0.17);
  });
});

describe('homeScaleFor (#447)', () => {
  const { width, height } = HOME_FRAME;
  const frame = centered(width, height, width, height);

  it('o giro do quadro do Figma (uns 7 px além da borda) cabe na folga: fica 0,85', () => {
    const turned = { ...frame, top: -7 };
    expect(homeScaleFor(frame, turned, width, height)).toBe(0.85);
  });

  it('sem peças, vale só a escala com o fator', () => {
    const empty = { top: Infinity, bottom: -Infinity, left: Infinity, right: -Infinity };
    expect(homeScaleFor(frame, empty, width, height)).toBe(0.85);
  });

  it('peça grande girada na borda passa da folga: a escala a põe inteira na janela', () => {
    // O retrato levado à borda direita e girado a 45°: ~180 px de desenho além do quadro.
    const turned = { ...frame, right: width + 180 };
    const scale = homeScaleFor(frame, turned, width, height);
    expect(scale).toBeLessThan(0.85);
    // Escala em torno do centro: a borda direita da peça fica dentro da janela.
    expect(width / 2 + (turned.right - width / 2) * scale).toBeLessThanOrEqual(width);
  });
});
