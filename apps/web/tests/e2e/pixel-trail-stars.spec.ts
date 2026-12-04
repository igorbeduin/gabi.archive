import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Page, test } from './fixtures/test';

/**
 * Brilhinhos do site (#701): o rastro do cursor e as explosões do scroll da Home (chaveiro e
 * estrelinha) desenham só a estrela de quatro pontas no rosa do conjunto (`$color-bg-pink`).
 *
 * Um script de início grava cada desenho do canvas da trilha: quantas vezes preencheu retângulo
 * (o pixel quadrado e a cruzinha de antes) e, a cada `fill()`, quantos vértices o contorno teve e
 * em que cor. Os pixels do canvas confirmam a cor do que ficou na tela.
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

type TrailFill = { vertices: number; color: string; x: number; y: number };
type TrailDraws = { fillRect: number; fills: TrailFill[] };

async function recordTrailDraws(page: Page) {
  await page.addInitScript(() => {
    const draws = {
      fillRect: 0,
      fills: [] as { vertices: number; color: string; x: number; y: number }[],
    };
    let vertices = 0;
    // Primeiro vértice do contorno (a ponta de cima da estrela), em px CSS da tela.
    let firstX = 0;
    let firstY = 0;
    (window as unknown as { __trailDraws: typeof draws }).__trailDraws = draws;
    const proto = CanvasRenderingContext2D.prototype;
    const isTrail = (ctx: CanvasRenderingContext2D) =>
      ctx.canvas.classList.contains('pixel-trail-canvas');
    const wrap = <K extends 'fillRect' | 'beginPath' | 'moveTo' | 'lineTo' | 'fill'>(
      name: K,
      before: (ctx: CanvasRenderingContext2D, args: unknown[]) => void
    ) => {
      const original = proto[name] as (...args: unknown[]) => unknown;
      (proto as unknown as Record<string, unknown>)[name] = function (
        this: CanvasRenderingContext2D,
        ...args: unknown[]
      ) {
        if (isTrail(this)) {
          before(this, args);
        }
        return original.apply(this, args);
      };
    };
    wrap('fillRect', () => {
      draws.fillRect += 1;
    });
    wrap('beginPath', () => {
      vertices = 0;
    });
    wrap('moveTo', (_ctx, args) => {
      vertices += 1;
      firstX = Number(args[0]);
      firstY = Number(args[1]);
    });
    wrap('lineTo', () => {
      vertices += 1;
    });
    wrap('fill', (ctx) => {
      draws.fills.push({
        vertices,
        color: String(ctx.fillStyle).toLowerCase(),
        x: firstX,
        y: firstY,
      });
    });
  });
}

const readDraws = (page: Page) =>
  page.evaluate(() => (window as unknown as { __trailDraws: TrailDraws }).__trailDraws);

const resetDraws = (page: Page) =>
  page.evaluate(() => {
    const draws = (window as unknown as { __trailDraws: TrailDraws }).__trailDraws;
    draws.fillRect = 0;
    draws.fills.length = 0;
  });

/** Pixels visíveis do canvas da trilha (alfa ≥ 64) e quantos fogem do rosa. */
const samplePixels = (page: Page, pink: string) =>
  page.evaluate((hex) => {
    const canvas = document.querySelector<HTMLCanvasElement>('.pixel-trail-canvas');
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) {
      return { visible: 0, offColor: 0 };
    }
    const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    let visible = 0;
    let offColor = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 64) {
        continue;
      }
      visible += 1;
      const far =
        Math.abs(data[i] - r) > 16 ||
        Math.abs(data[i + 1] - g) > 16 ||
        Math.abs(data[i + 2] - b) > 16;
      if (far) {
        offColor += 1;
      }
    }
    return { visible, offColor };
  }, pink);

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

  test('o rastro do cursor desenha estrelas rosa de quatro pontas', async ({ page }) => {
    await page.goto('/');
    await page.mouse.move(300, 300);
    await expect(page.locator('#pixel-trail-layer .pixel-trail-canvas')).toHaveCount(1);

    for (let i = 1; i <= 12; i++) {
      await page.mouse.move(300 + i * 30, 300 + i * 12);
    }
    // Espera um quadro com estrelas na tela antes de conferir a cor.
    await expect.poll(async () => (await samplePixels(page, PINK)).visible).toBeGreaterThan(0);
    const pixels = await samplePixels(page, PINK);
    expect(pixels.offColor).toBe(0);

    expectPinkStars(await readDraws(page));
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
    expectPinkStars(await readDraws(page));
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
