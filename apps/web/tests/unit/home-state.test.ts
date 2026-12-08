import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { HOME_MENU_FIT } from '../../src/components/pages-content/Home/components/HomeSection/home-fit';
import {
  HOME_OPENING_FILL,
  HOME_STATE_DURATION_MS,
  HOME_STATE_REVEAL_DELAY,
  homeOpeningFor,
} from '../../src/components/pages-content/Home/components/HomeSection/home-state';

/** Colagem do quadro do Figma (#352): 1920 × 866 no topo do shell de 1920 × 1080. */
const STAGE = { left: 0, top: 0, width: 1920, height: 866 };

/** Onde a colagem cai na tela com a escala `fit` e a abertura por cima, em torno do centro. */
function onScreen(fit: number, width: number, height: number) {
  const o = homeOpeningFor(STAGE, fit, width, height);
  const k = o.scale * fit;
  const cx = width / 2 + o.x + k * (STAGE.left + STAGE.width / 2 - width / 2);
  const cy = height / 2 + o.y + k * (STAGE.top + STAGE.height / 2 - height / 2);
  return { cx, cy, w: k * STAGE.width, h: k * STAGE.height };
}

describe('homeOpeningFor (#705)', () => {
  it('em 1920 × 1080 a colagem fica com 92% da largura e centrada', () => {
    const s = onScreen(1, 1920, 1080);
    expect(s.w / 1920).toBeCloseTo(HOME_OPENING_FILL, 3);
    expect(s.h / 1080).toBeLessThan(HOME_OPENING_FILL);
    expect(s.cx).toBeCloseTo(960, 0);
    expect(s.cy).toBeCloseTo(540, 0);
  });

  it('numa tela larga limita pela altura', () => {
    const fit = 1000 / 1080;
    const s = onScreen(fit, 2560, 1000);
    expect(s.h / 1000).toBeCloseTo(HOME_OPENING_FILL, 3);
    expect(s.w / 2560).toBeLessThan(HOME_OPENING_FILL);
    expect(s.cx).toBeCloseTo(1280, 0);
    expect(s.cy).toBeCloseTo(500, 0);
  });

  it('sem layout (caixa ou escala zerada) não mexe em nada', () => {
    expect(homeOpeningFor({ ...STAGE, width: 0 }, 1, 1920, 1080)).toEqual({
      scale: 1,
      x: 0,
      y: 0,
    });
    expect(homeOpeningFor(STAGE, 0, 1920, 1080)).toEqual({ scale: 1, x: 0, y: 0 });
  });
});

describe('Tempos da troca de estado (#705)', () => {
  // O CSS anima com os tokens do SCSS, e o script trava os gestos com as constantes do TS: têm de
  // ser os mesmos valores.
  const scss = readFileSync(
    join(import.meta.dirname, '../../../../packages/styles/_variables.scss'),
    'utf8'
  );
  const token = (name: string) => new RegExp(`^\\$${name}:\\s*([^;]+);`, 'm').exec(scss)?.[1];

  it('a duração e o atraso do SCSS são os do TS', () => {
    expect(token('home-state-duration')).toBe(`${HOME_STATE_DURATION_MS}ms`);
    expect(Number(token('home-state-reveal-delay'))).toBe(HOME_STATE_REVEAL_DELAY);
  });

  it('o fator do menu no SCSS é o `HOME_MENU_FIT` do TS (a dica do Colagens usa o SCSS, #509)', () => {
    expect(Number(token('home-menu-fit'))).toBe(HOME_MENU_FIT);
  });
});
