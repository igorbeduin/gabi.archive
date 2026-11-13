import type { Page } from '@playwright/test';
import { settleHome } from './fixtures/settle';
import { expect, test } from './fixtures/test';

/**
 * #416: com a Home encolhida por `transform: scale` (#330), o contorno tracejado (ghost) do hover
 * do menu saía menor que o texto e puxado para cima/esquerda: o `syncGhostPerimeter` media em px
 * de tela e gravava em px de layout dentro do shell escalado. O ghost tem de envolver o texto com
 * folga parecida dos dois lados em qualquer escala.
 */
const REFERENCE = { width: 1920, height: 1080 } as const;
const SCALED_VIEWPORTS = [
  { width: 1280, height: 720 },
  { width: 1366, height: 650 },
  { width: 1280, height: 657 },
  { width: 1440, height: 790 },
] as const;

type Rect = { left: number; right: number; top: number; bottom: number; height: number };

/** Folga do ghost em volta do texto em repouso, em px de tela, item a item do menu. */
async function measureGhosts(page: Page, viewport: { width: number; height: number }) {
  await page.setViewportSize(viewport);
  await page.goto('/');
  await settleHome(page);
  const scale = Number(
    (await page.locator('[data-home-sections]').getAttribute('data-home-scale')) ?? '1'
  );

  const titles = page.locator('.collage__nav [data-halo-title][data-pop-on-hover]');
  const count = await titles.count();
  // Cinco links no menu, e "Trabalhos Selecionados" tem um HaloTitle por linha.
  expect(count).toBeGreaterThanOrEqual(6);

  // Caixas do texto em repouso, antes de qualquer hover: no hover o texto sobe e o ghost fica no
  // lugar, e o link de duas linhas ergue as duas juntas.
  const fills: Rect[] = await titles.evaluateAll((els) =>
    els.map((el) => {
      const fill = el.querySelector('.halo-title__fill');
      return (fill ?? el).getBoundingClientRect().toJSON();
    })
  );

  const items = [];
  for (let i = 0; i < count; i++) {
    const title = titles.nth(i);
    const fill = fills[i];
    const label = (await title.locator('.halo-title__fill').innerText()).replace(/\s+/g, ' ');

    await title.hover();
    const path = title.locator('[data-halo-ghost-path]');
    await expect(path).toHaveAttribute('d', /^M /);
    const ghost: Rect = await path.evaluate((el) => el.getBoundingClientRect().toJSON());

    items.push({
      label,
      fill,
      ghost,
      left: fill.left - ghost.left,
      right: ghost.right - fill.right,
      top: fill.top - ghost.top,
      bottom: ghost.bottom - fill.bottom,
    });
  }
  return { scale, items };
}

/** O ghost passa dos dois lados do texto, com folga parecida (sem puxar para a origem). */
function expectWrapsHorizontally(items: Awaited<ReturnType<typeof measureGhosts>>['items']) {
  for (const item of items) {
    const info = JSON.stringify(item);
    expect(item.left, info).toBeGreaterThan(0);
    expect(item.right, info).toBeGreaterThan(0);
    expect(Math.abs(item.left - item.right), info).toBeLessThan(3);
    expect(item.top, info).toBeGreaterThan(0);
  }
}

test.describe('Ghost do menu da Home com a Home escalada (#416)', () => {
  test.beforeEach(async ({ page, isMobile }) => {
    test.skip(isMobile, 'hover de mouse');
    await page.addInitScript(() => {
      localStorage.setItem('gabi-debug', '0');
    });
  });

  // Em 1920×1080 a Home fica a 85% do quadro (HOME_FIT_FACTOR, #375).
  test('1920×1080 (escala 0,85): o ghost envolve o texto de cada item', async ({ page }) => {
    const { scale, items } = await measureGhosts(page, REFERENCE);
    expect(scale).toBeCloseTo(0.85, 3);
    expectWrapsHorizontally(items);
  });

  for (const viewport of SCALED_VIEWPORTS) {
    test(`${viewport.width}×${viewport.height}: o ghost acompanha o texto como em 1920×1080`, async ({
      page,
    }) => {
      const reference = await measureGhosts(page, REFERENCE);
      const scaled = await measureGhosts(page, viewport);
      expect(scaled.scale).toBeLessThan(reference.scale);
      expectWrapsHorizontally(scaled.items);

      // Mesma forma que em 1920×1080: as folgas, em proporção da altura do texto, não mudam.
      expect(scaled.items.length).toBe(reference.items.length);
      scaled.items.forEach((item, i) => {
        const ref = reference.items[i];
        const info = JSON.stringify({ item, ref });
        for (const side of ['left', 'right', 'top', 'bottom'] as const) {
          expect(item[side] / item.fill.height, `${side} ${info}`).toBeCloseTo(
            ref[side] / ref.fill.height,
            1
          );
        }
      });
    });
  }
});
