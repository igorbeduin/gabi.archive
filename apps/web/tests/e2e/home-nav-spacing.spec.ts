import type { Page } from '@playwright/test';
import { openHomeMenu, settleHome } from './fixtures/settle';
import { expect, test } from './fixtures/test';

/**
 * #709 — o mesmo espaço entre todos os itens do menu da Home (pedido da Gabi), desde a #769 o do
 * Figma (uns 70 px em 1920 × 1080). O espaço é o vão entre as caixas da tinta de itens vizinhos: a
 * capitular e o resto de cada linha, e no rótulo empilhado as duas linhas juntas. A caixa do link
 * não serve: a do empilhado reserva o recuo de "Selecionados" e sobra à direita de "Trabalhos".
 *
 * Antes da correção, em 1440 × 900: 15,3 px entre os quatro primeiros pares e 37,4 px de
 * "Trabalhos" a "Contato"; em 1920 × 1080, 20,4 e 49,8.
 */

/**
 * Diferença tolerada entre o maior e o menor vão, em px de tela: o layout em subpixel e os recuos
 * do rótulo empilhado, medidos com três casas no fator do token (0,06 px de desenho). Antes da
 * correção, a diferença era de 22 px em 1440 e de 29 px em 1920.
 */
const MAX_SPREAD = 1;

/**
 * O vão de referência em px de desenho: os "uns 70 px" do Figma "TELA INICIAL" em 1920 × 1080 que
 * o dono pediu (#769; de #709 a #769, 58,6, o de "Trabalhos" → "Contato" de antes). No PNG do
 * Figma em 1920 × 1080, medido como aqui (tinta a tinta), os vãos são 86, 82, 59 e 63 px, média
 * 72,5: desiguais no desenho, iguais no site (#709).
 */
const REFERENCE_GAP = 70;
const REFERENCE_TOLERANCE = 1.5;
/** Em 1920 × 1080, o vão na tela fica a ±4 px do Figma (aceite da #769). */
const FIGMA_SCREEN_TOLERANCE = 4;

const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 1920, height: 1080 },
  // Em landscape o menu mantém a linha única do quadro de desktop (#894 altera apenas retrato <= 768 px).
  { width: 844, height: 390 },
];

/** Vãos entre itens vizinhos, em px de tela, e a escala da Home. */
async function navGaps(page: Page) {
  return page.locator('.collage__nav').evaluate((nav) => {
    const links = [...nav.querySelectorAll<HTMLElement>(':scope > .collage__nav-link')];
    const inks = links.map((link) => {
      const boxes = [
        ...link.querySelectorAll(
          '.halo-title__fill .dynamic-title__pixel, .halo-title__fill .dynamic-title__display'
        ),
      ].map((span) => {
        const range = document.createRange();
        range.selectNodeContents(span);
        return range.getBoundingClientRect();
      });
      return {
        left: Math.min(...boxes.map((b) => b.left)),
        right: Math.max(...boxes.map((b) => b.right)),
        cy: link.getBoundingClientRect().top + link.getBoundingClientRect().height / 2,
      };
    });
    return {
      scale: Number(
        document.querySelector('[data-home-sections]')?.getAttribute('data-home-scale') ?? '1'
      ),
      // Desvio do centro vertical dos links em relação ao primeiro: numa linha só, ~0.
      rowDrift: Math.max(...inks.map((ink) => Math.abs(ink.cy - inks[0].cy))),
      gaps: inks.slice(1).map((ink, i) => ink.left - inks[i].right),
    };
  });
}

test.describe('menu da Home: o mesmo espaço entre os itens (#709)', () => {
  test.beforeEach(async ({ page, isMobile }) => {
    test.skip(isMobile, 'as janelas de celular entram com setViewportSize');
    await page.addInitScript(() => {
      localStorage.setItem('gabi-debug', '0');
    });
  });

  for (const path of ['/', '/en/']) {
    for (const viewport of VIEWPORTS) {
      test(`${path} em ${viewport.width}×${viewport.height}`, async ({ page }) => {
        await page.setViewportSize(viewport);
        await page.goto(path);
        await settleHome(page);
        // A dica e o menu aparecem no estado "menu", depois de um gesto (#705).
        await openHomeMenu(page);

        const { scale, rowDrift, gaps } = await navGaps(page);
        const label = JSON.stringify(gaps.map((gap) => Number(gap.toFixed(1))));
        expect(rowDrift, 'menu numa linha só').toBeLessThanOrEqual(2);
        expect(gaps).toHaveLength(5);
        expect(Math.max(...gaps) - Math.min(...gaps), `vãos ${label}`).toBeLessThanOrEqual(
          MAX_SPREAD
        );
        for (const gap of gaps) {
          expect(
            Math.abs(gap / scale - REFERENCE_GAP),
            `vão em px de desenho ${label}`
          ).toBeLessThanOrEqual(REFERENCE_TOLERANCE);
          if (viewport.width === 1920) {
            // Na tela, o vão do Figma a 0,85: o estado "menu" com folga (#705; na #769, a escala 1).
            expect(scale).toBe(0.85);
            expect(
              Math.abs(gap - REFERENCE_GAP * 0.85),
              `vão na tela ${label}`
            ).toBeLessThanOrEqual(FIGMA_SCREEN_TOLERANCE);
          }
        }
      });
    }
  }
});
