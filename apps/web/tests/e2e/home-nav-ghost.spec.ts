import type { Page } from '@playwright/test';
import { settleHome } from './fixtures/settle';
import { expect, test } from './fixtures/test';

/**
 * Contorno tracejado (ghost) do hover dos itens do menu da Home (#416).
 *
 * No hover, o HaloTitle sobe e deixa no lugar um path SVG tracejado no perímetro da silhueta do
 * halo. Em telas de notebook a Home encolhe com `transform: scale` (#330), e o `halo-title.ts`
 * media o texto em px de tela e desenhava em px de layout: a escala entrava duas vezes e o
 * contorno saía menor que o texto, puxado para o canto superior esquerdo.
 *
 * A prova: em px de layout (px de tela ÷ escala da Home), a caixa do contorno em relação à caixa
 * do item é a mesma com e sem escala. A referência é 1920×1080, onde a escala é 1.
 */

const REFERENCE = { width: 1920, height: 1080 } as const;

/**
 * Janelas do #330 em que a Home encolhe. Todas com 1280 px ou mais de largura: o `size="xl"` do
 * menu (`clamp(1.5rem, 1.2rem + 1vw, 2rem)`) satura em 32 px a partir daí, então o texto tem o
 * mesmo tamanho de layout que em 1920×1080 e só a escala muda. Abaixo disso a fonte encolhe e a
 * comparação com a referência deixa de valer.
 */
const SCALED_VIEWPORTS = [
  { width: 1280, height: 657 },
  { width: 1280, height: 720 },
  { width: 1366, height: 650 },
  { width: 1440, height: 790 },
] as const;

/** Diferença tolerada, em px de layout (antialias e arredondamento do traço do contorno). */
const TOLERANCE_PX = 1.5;

/** Diferença tolerada entre a folga esquerda e a direita na referência, em px de layout. */
const SYMMETRY_PX = 3;

type Ghost = {
  /** Texto do item, para a mensagem do teste. */
  label: string;
  /** Caixa do contorno relativa à caixa do HaloTitle, em px de layout. */
  left: number;
  top: number;
  right: number;
  bottom: number;
};

/** Escala aplicada ao `.home-shell` pelo `home-fit.ts` (1 sem escala). */
async function homeScale(page: Page): Promise<number> {
  const raw = await page.locator('[data-home-sections]').getAttribute('data-home-scale');
  const scale = Number.parseFloat(raw ?? '1');
  return Number.isFinite(scale) && scale > 0 ? scale : 1;
}

/**
 * Passa o mouse em cada item do menu e mede o contorno de cada HaloTitle dele (o "Trabalhos /
 * Selecionados" tem dois). O ghost só é construído no primeiro hover.
 */
async function measureGhosts(page: Page): Promise<Ghost[]> {
  const links = page.locator('.collage__nav a');
  const count = await links.count();
  expect(count, 'itens do menu da Home').toBeGreaterThanOrEqual(6);

  const ghosts: Ghost[] = [];
  for (let i = 0; i < count; i++) {
    const link = links.nth(i);
    await link.hover();
    const paths = link.locator('[data-halo-ghost-path]');
    await expect
      .poll(() =>
        paths.evaluateAll((els) => els.every((el) => (el.getAttribute('d') ?? '') !== ''))
      )
      .toBe(true);

    const measured = await link.evaluate((el) => {
      // Escala lida junto com a medição: um reajuste tardio do `home-fit.ts` não a desatualiza.
      const raw = el.closest('[data-home-sections]')?.getAttribute('data-home-scale');
      const parsed = Number.parseFloat(raw ?? '1');
      const s = Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
      return [...el.querySelectorAll<HTMLElement>('[data-halo-title][data-pop-on-hover]')].map(
        (root) => {
          // A raiz do HaloTitle não sobe no hover (o lift e as camadas é que sobem).
          const box = root.getBoundingClientRect();
          const path = root.querySelector('[data-halo-ghost-path]');
          if (!path) {
            throw new Error('HaloTitle com popOnHover sem path do ghost');
          }
          const ghost = path.getBoundingClientRect();
          return {
            label:
              root.querySelector('.halo-title__fill .visually-hidden')?.textContent?.trim() ?? '?',
            left: (ghost.left - box.left) / s,
            top: (ghost.top - box.top) / s,
            right: (ghost.right - box.right) / s,
            bottom: (ghost.bottom - box.bottom) / s,
          };
        }
      );
    });
    ghosts.push(...measured);
  }
  return ghosts;
}

async function openHome(page: Page, viewport: { width: number; height: number }) {
  await page.setViewportSize(viewport);
  await page.goto('/');
  await settleHome(page);
}

test.describe('Contorno tracejado do menu da Home acompanha o texto com a Home escalada (#416)', () => {
  test.beforeEach(async ({ page, isMobile }) => {
    test.skip(isMobile, 'hover de mouse; o celular não escala a Home');
    await page.addInitScript(() => {
      localStorage.setItem('gabi-debug', '0');
    });
  });

  test('1920×1080 (sem escala): o contorno envolve cada item dos dois lados', async ({ page }) => {
    await openHome(page, REFERENCE);
    expect(await homeScale(page)).toBe(1);

    const ghosts = await measureGhosts(page);
    for (const g of ghosts) {
      // O halo passa da caixa do texto dos dois lados; o contorno vai junto.
      expect(g.left, `${g.label}: contorno à esquerda do texto`).toBeLessThan(0);
      expect(g.right, `${g.label}: contorno à direita do texto`).toBeGreaterThan(0);
      expect(g.top, `${g.label}: contorno acima do texto`).toBeLessThan(0);
      expect(
        Math.abs(-g.left - g.right),
        `${g.label}: folga parecida dos dois lados (${(-g.left).toFixed(2)} e ${g.right.toFixed(2)})`
      ).toBeLessThanOrEqual(SYMMETRY_PX);
    }
  });

  for (const viewport of SCALED_VIEWPORTS) {
    test(`${viewport.width}×${viewport.height}: mesmo contorno que em 1920×1080, em px de layout`, async ({
      page,
    }) => {
      // Duas cargas da Home e um hover por item: passa dos 30 s padrão em máquina carregada.
      test.slow();
      await openHome(page, REFERENCE);
      const reference = await measureGhosts(page);

      await openHome(page, viewport);
      expect(await homeScale(page), 'a Home encolhe nesta janela').toBeLessThan(1);
      const scaled = await measureGhosts(page);

      expect(scaled.map((g) => g.label)).toEqual(reference.map((g) => g.label));
      for (const [i, g] of scaled.entries()) {
        const ref = reference[i];
        for (const side of ['left', 'top', 'right', 'bottom'] as const) {
          expect
            .soft(
              Math.abs(g[side] - ref[side]),
              `${g.label}, lado ${side}: ${g[side].toFixed(2)} vs ${ref[side].toFixed(2)} em 1920×1080`
            )
            .toBeLessThanOrEqual(TOLERANCE_PX);
        }
      }
    });
  }
});
