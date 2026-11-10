import { describe, expect, it } from 'vitest';
import {
  computeHomeFitScale,
  HOME_SCALE_VAR,
  homeScaleOf,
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
