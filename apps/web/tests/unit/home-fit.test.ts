import { describe, expect, it } from 'vitest';
import {
  computeHomeFitScale,
  HOME_FRAME,
  HOME_MENU_FIT,
  HOME_SCALE_VAR,
  HOME_TURNED_SLACK,
  homeScaleFor,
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

// Desde a #705 o estado "menu" fica com folga: a escala que cabe vezes `HOME_MENU_FIT` (0,85,
// decisão do dono de 08/12/2026). Na #769 era a escala cheia (1 em 1920 × 1080).
describe('homeScaleFor (#447, #769, #705)', () => {
  const { width, height } = HOME_FRAME;
  const frame = centered(width, height, width, height);

  it('em 1920 × 1080, o quadro do Figma fica a HOME_MENU_FIT da tela (#705)', () => {
    // O retrato do quadro do Figma, girado 5,25°, passa 7,05 px do topo: dentro da folga.
    const turned = { ...frame, top: -7.05 };
    expect(HOME_TURNED_SLACK).toBeGreaterThan(7.05);
    expect(HOME_MENU_FIT).toBe(0.85);
    expect(homeScaleFor(frame, turned, width, height)).toBe(HOME_MENU_FIT);
  });

  it('em janela menor, a escala é a que cabe vezes HOME_MENU_FIT (#705)', () => {
    const content = centered(width, height, 1280, 657);
    const turned = { ...content, top: content.top - 7.05 };
    expect(computeHomeFitScale(content, 1280, 657)).toBe(0.608);
    expect(homeScaleFor(content, turned, 1280, 657)).toBe(0.516);
  });

  it('na fronteira da folga: 7,9 px além não muda a escala, 8,1 px além cabe inteira', () => {
    expect(HOME_TURNED_SLACK).toBe(8);
    const inside = { ...frame, top: -7.9 };
    expect(homeScaleFor(frame, inside, width, height)).toBe(HOME_MENU_FIT);
    const beyond = { ...frame, top: -8.1 };
    const scale = homeScaleFor(frame, beyond, width, height);
    expect(scale).toBeLessThan(HOME_MENU_FIT);
    // Escala em torno do centro: o topo da caixa girada fica dentro da janela.
    expect(height / 2 - (height / 2 - beyond.top) * scale).toBeGreaterThanOrEqual(0);
  });

  it('sem peças, vale só a escala que cabe', () => {
    const empty = { top: Infinity, bottom: -Infinity, left: Infinity, right: -Infinity };
    expect(homeScaleFor(frame, empty, width, height)).toBe(HOME_MENU_FIT);
  });

  it('peça grande girada na borda passa da folga: a escala a põe inteira na janela', () => {
    // O retrato levado à borda direita e girado a 45°: ~180 px de desenho além do quadro.
    const turned = { ...frame, right: width + 180 };
    const scale = homeScaleFor(frame, turned, width, height);
    expect(scale).toBeLessThan(HOME_MENU_FIT);
    // Escala em torno do centro: a borda direita da peça fica dentro da janela.
    expect(width / 2 + (turned.right - width / 2) * scale).toBeLessThanOrEqual(width);
  });
});
