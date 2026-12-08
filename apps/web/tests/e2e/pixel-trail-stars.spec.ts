import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Page, test } from './fixtures/test';
import {
  readDraws,
  recordTrailDraws,
  resetDraws,
  samplePixels,
  sweepPointer,
  type TrailDraws,
  uniqueStarRadii,
} from './fixtures/trail-draws';

/**
 * Brilhinhos do site (#701): o rastro do cursor e as explosões do scroll da Home (chaveiro e
 * estrelinha) desenham só a estrela de quatro pontas no rosa do conjunto (`$color-bg-pink`).
 * Sem configuração no `site.json`, o rosa misturado (#770): a cada 4 estrelas, a 4ª sai 2,5× maior
 * (pequenas de 3 a 6 px, grandes de 7,5 a 15 px), no rastro e nas explosões.
 *
 * Um script de início grava cada desenho do canvas da trilha (`fixtures/trail-draws.ts`): quantas
 * vezes preencheu retângulo (o pixel quadrado e a cruzinha de antes) e, a cada `fill()`, quantos
 * vértices o contorno teve, em que cor e com que raio. Os pixels do canvas confirmam a cor do que
 * ficou na tela. A configuração trocada no `site.json` é a `site-sparkles.spec.ts`.
 */

/** O rosa do conjunto, lido do token (segue a paleta nova da #702 quando ela trocar o valor). */
const PINK = (() => {
  const scss = readFileSync(
    join(import.meta.dirname, '../../../../packages/styles/_variables.scss'),
    'utf8'
  );
  const match = scss.match(/^\$color-bg-pink:\s*(#[0-9a-fA-F]{6});/m);
  if (!match) {
    throw new Error('token $color-bg-pink não encontrado em packages/styles/_variables.scss');
  }
  return match[1].toLowerCase();
})();

/** Raio (px) em volta do ponto de saída em que uma estrela conta como daquela fonte. */
const NEAR_PX = 60;

async function emitOrigin(page: Page, selector: string) {
  const box = await page.locator(selector).boundingBox();
  expect(box, selector).toBeTruthy();
  const b = box as { x: number; y: number; width: number; height: number };
  return { x: b.x + b.width * 0.5, y: b.y + b.height * 0.2 };
}

/** Alguma estrela desenhada perto do ponto de saída (a ponta de cima fica a até 6 px do centro). */
const starsNear = (draws: TrailDraws, origin: { x: number; y: number }) =>
  draws.fills.some((fill) => Math.hypot(fill.x - origin.x, fill.y - origin.y) < NEAR_PX);

/**
 * O rosa misturado (#770): toda estrela pequena (3 a 6 px) ou grande (7,5 a 15 px), e uma grande a
 * cada 4. A conta é pelas estrelas desenhadas (cada uma conta uma vez pelo raio): uma estrela que
 * nasceu e ainda não foi desenhada, ou duas com o mesmo raio, mudam a conta em no máximo 1.
 */
function expectMixedSizes(draws: TrailDraws, minStars: number) {
  const radii = uniqueStarRadii(draws);
  expect(radii.length).toBeGreaterThanOrEqual(minStars);
  const small = radii.filter((r) => r >= 3 && r <= 6);
  const big = radii.filter((r) => r >= 7.5 && r <= 15);
  expect(small.length + big.length, `raios fora das faixas: ${radii.join(', ')}`).toBe(
    radii.length
  );
  expect(
    Math.abs(big.length - radii.length / 4),
    `${big.length} grandes de ${radii.length}`
  ).toBeLessThanOrEqual(1);
  expect(big.length).toBeGreaterThan(0);
}

function expectPinkStars(draws: TrailDraws) {
  // Nada de pixel quadrado nem cruzinha: só contornos preenchidos.
  expect(draws.fillRect).toBe(0);
  expect(draws.fills.length).toBeGreaterThan(0);
  for (const fill of draws.fills) {
    // Estrela de quatro pontas: 4 pontas + 4 cantos internos.
    expect(fill.vertices).toBe(8);
    expect(fill.color).toBe(PINK);
  }
}

test.describe('brilhinhos em estrela rosa de quatro pontas (#701)', () => {
  test.beforeEach(async ({ page }) => {
    await recordTrailDraws(page);
  });

  test('o rastro do cursor desenha estrelas rosa de quatro pontas, misturadas (#770)', async ({
    page,
  }) => {
    await page.goto('/');
    // Sem configuração no fixture: a camada não leva `data-sparkles`.
    await expect(page.locator('#pixel-trail-layer')).not.toHaveAttribute('data-sparkles');
    await sweepPointer(page, 16);
    // Espera um quadro com estrelas na tela antes de conferir a cor.
    await expect.poll(async () => (await samplePixels(page, PINK)).visible).toBeGreaterThan(0);
    const pixels = await samplePixels(page, PINK);
    expect(pixels.offColor).toBe(0);

    const draws = await readDraws(page);
    expectPinkStars(draws);
    expectMixedSizes(draws, 8);
  });

  test('o scroll da Home solta estrelas rosa de quatro pontas do chaveiro e da estrelinha', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.locator('#pixel-trail-layer .pixel-trail-canvas')).toHaveCount(1);
    await expect(page.locator('[data-keychain-bound="true"]')).toHaveCount(1);
    await expect(page.locator('[data-rotate-bound="true"]').first()).toBeAttached();
    // Ponto de onde cada fonte emite (`emitFromElement`: centro na horizontal, 20% da altura).
    const keychainOrigin = await emitOrigin(page, '[data-home-chaveiro]');
    const starOrigin = await emitOrigin(page, '.collage__star--right-gif [data-rotate-on-scroll]');
    // As fontes ficam longe uma da outra: o raio de busca não confunde as duas.
    expect(
      Math.hypot(keychainOrigin.x - starOrigin.x, keychainOrigin.y - starOrigin.y)
    ).toBeGreaterThan(2 * NEAR_PX);
    await resetDraws(page);

    // Só wheel, sem mover o ponteiro: o que for desenhado vem das explosões do scroll (cada troca
    // de sentido balança o chaveiro; os quatro giram a estrelinha além dos 30° entre explosões).
    for (const deltaY of [400, -400, 400, -400]) {
      await page.evaluate((dy) => {
        window.dispatchEvent(
          new WheelEvent('wheel', { deltaY: dy, bubbles: true, cancelable: true })
        );
      }, deltaY);
    }

    // As duas fontes soltam estrelas: há desenho perto do ponto de saída de cada uma. Depois, tudo
    // o que foi desenhado tem de ser estrela rosa.
    await expect
      .poll(async () => {
        const draws = await readDraws(page);
        return {
          keychain: starsNear(draws, keychainOrigin),
          star: starsNear(draws, starOrigin),
        };
      })
      .toEqual({ keychain: true, star: true });
    const draws = await readDraws(page);
    expectPinkStars(draws);
    // As explosões também misturam: cada uma solta 6, e a contagem segue entre elas.
    expectMixedSizes(draws, 4);
  });

  test('com movimento reduzido, nenhum brilhinho é desenhado', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    await expect(page.locator('[data-tilt-bound="true"]')).toHaveCount(3);
    await page.mouse.move(200, 200);
    await page.mouse.move(500, 400);
    await page.evaluate(() => {
      window.dispatchEvent(
        new WheelEvent('wheel', { deltaY: 400, bubbles: true, cancelable: true })
      );
    });
    await page.waitForTimeout(300); // espera-fixa: provar que nada aparece depois do gesto

    await expect(page.locator('.pixel-trail-canvas')).toHaveCount(0);
    const draws = await readDraws(page);
    expect(draws.fillRect).toBe(0);
    expect(draws.fills).toEqual([]);
  });
});
