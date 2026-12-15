import type { Page } from '@playwright/test';
import { openHomeMenu, settleHome } from './fixtures/settle';
import { expect, test } from './fixtures/test';

/**
 * Composição da Home centralizada na vertical (#844, pedido da Gabi na revisão de 10/12/2026):
 * sem o vazio em cima. Na abertura (#705) só a colagem aparece, e o espaço livre acima das peças
 * é o mesmo que o abaixo delas; antes, a abertura centrava a seção `stage`, e as peças, mais
 * baixas que o meio dela, deixavam ~60 px a mais em cima do que embaixo em 1920 × 1080. No menu, o
 * espaço acima das peças e o abaixo dos links do menu continuam equivalentes. Em nenhum dos dois
 * a composição sai da tela ou passa por baixo dos controles do canto superior direito.
 */

/** MacBook Pro 14" da Gabi (#704), com e sem a barra do navegador, e o quadro do Figma. */
const VIEWPORTS = [
  { width: 1512, height: 982 },
  { width: 1512, height: 860 },
  { width: 1920, height: 1080 },
] as const;

/** Abertura: a faixa das peças é o que se centraliza, então a diferença é só de arredondamento. */
const OPENING_TOLERANCE_PX = 2;

/**
 * Menu: a escala (`fitHome`) centra o shell inteiro (colagem, dica e menu), e o fim do menu tem
 * alguma folga abaixo dos links. A diferença entre o espaço de cima e o de baixo fica abaixo de 3%
 * da altura da tela (hoje: ~27 px de 1080, com a composição um pouco acima do meio, não abaixo).
 */
const MENU_TOLERANCE = 0.03;

type Box = { top: number; bottom: number; left: number; right: number };

type Measure = {
  state: string | null;
  pieces: Box;
  menu: Box;
  controls: Box[];
  viewport: { w: number; h: number };
};

async function measure(page: Page): Promise<Measure> {
  return page.evaluate(() => {
    const union = (els: Iterable<Element>): Box => {
      const box = { top: Infinity, bottom: -Infinity, left: Infinity, right: -Infinity };
      for (const el of els) {
        const r = el.getBoundingClientRect();
        if (r.width === 0 && r.height === 0) {
          continue;
        }
        box.top = Math.min(box.top, r.top);
        box.bottom = Math.max(box.bottom, r.bottom);
        box.left = Math.min(box.left, r.left);
        box.right = Math.max(box.right, r.right);
      }
      return box;
    };
    const shell = document.querySelector<HTMLElement>('[data-home-sections]');
    const controls = [...document.querySelectorAll('.global-return > *')]
      .map((el) => el.getBoundingClientRect())
      .filter((r) => r.width > 0 && r.height > 0)
      .map((r) => ({ top: r.top, bottom: r.bottom, left: r.left, right: r.right }));
    return {
      state: shell?.getAttribute('data-home-state') ?? null,
      // O que aparece de cada peça: a caixa do visual, com o giro e a escala própria.
      pieces: union(
        document.querySelectorAll('[data-home-section="stage"] .collage-editable__visual')
      ),
      menu: union(document.querySelectorAll('[data-home-section="nav"] a[href]')),
      controls,
      viewport: { w: window.innerWidth, h: window.innerHeight },
    };
  });
}

function expectInsideAndClear(m: Measure) {
  const info = JSON.stringify(m);
  expect(m.pieces.top, info).toBeGreaterThanOrEqual(-1);
  expect(m.pieces.bottom, info).toBeLessThanOrEqual(m.viewport.h + 1);
  expect(m.pieces.left, info).toBeGreaterThanOrEqual(-1);
  expect(m.pieces.right, info).toBeLessThanOrEqual(m.viewport.w + 1);
  expect(m.controls.length, 'os controles do canto estão à vista').toBeGreaterThan(0);
  for (const c of m.controls) {
    const overlaps =
      c.left < m.pieces.right &&
      c.right > m.pieces.left &&
      c.top < m.pieces.bottom &&
      c.bottom > m.pieces.top;
    expect(overlaps, `controle ${JSON.stringify(c)} sobre a composição: ${info}`).toBe(false);
  }
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('gabi-debug', '0');
  });
});

for (const path of ['/', '/en'] as const) {
  for (const viewport of VIEWPORTS) {
    test(`${path} em ${viewport.width}×${viewport.height}: composição centrada na vertical`, async ({
      page,
      isMobile,
    }) => {
      test.skip(isMobile, 'tamanhos de computador');
      await page.setViewportSize(viewport);
      await page.goto(path);
      await settleHome(page);

      const opening = await measure(page);
      expect(opening.state).toBe('opening');
      const above = opening.pieces.top;
      const below = opening.viewport.h - opening.pieces.bottom;
      expect(
        Math.abs(above - below),
        `abertura: ${above.toFixed(1)} px em cima, ${below.toFixed(1)} px embaixo`
      ).toBeLessThanOrEqual(OPENING_TOLERANCE_PX);
      expectInsideAndClear(opening);

      await openHomeMenu(page);
      const menu = await measure(page);
      expect(menu.state).toBe('menu');
      const menuAbove = menu.pieces.top;
      const menuBelow = menu.viewport.h - menu.menu.bottom;
      expect(
        Math.abs(menuAbove - menuBelow),
        `menu: ${menuAbove.toFixed(1)} px em cima, ${menuBelow.toFixed(1)} px embaixo`
      ).toBeLessThanOrEqual(MENU_TOLERANCE * menu.viewport.h);
      expectInsideAndClear(menu);
    });
  }
}
