import { expect, type Page } from './test';

/**
 * Gravação dos desenhos do canvas dos brilhinhos (#701, #770), para as specs do rastro.
 *
 * Um script de início envolve o contexto 2D: conta os `fillRect` (o pixel quadrado e a cruzinha de
 * antes) e, a cada `fill()` do canvas da trilha, guarda quantos vértices o contorno teve, a cor, o
 * primeiro vértice (a ponta de cima da estrela, em px CSS) e o raio (a 3ª chamada do contorno é a
 * ponta da direita, em `x + raio`).
 */

export type TrailFill = { vertices: number; color: string; x: number; y: number; radius: number };
export type TrailDraws = { fillRect: number; fills: TrailFill[] };

export async function recordTrailDraws(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const draws = {
      fillRect: 0,
      fills: [] as { vertices: number; color: string; x: number; y: number; radius: number }[],
    };
    let points: [number, number][] = [];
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
      points = [];
    });
    wrap('moveTo', (_ctx, args) => {
      points.push([Number(args[0]), Number(args[1])]);
    });
    wrap('lineTo', (_ctx, args) => {
      points.push([Number(args[0]), Number(args[1])]);
    });
    wrap('fill', (ctx) => {
      const [top, , right] = points;
      draws.fills.push({
        vertices: points.length,
        color: String(ctx.fillStyle).toLowerCase(),
        x: top?.[0] ?? 0,
        y: top?.[1] ?? 0,
        radius: (right?.[0] ?? 0) - (top?.[0] ?? 0),
      });
    });
  });
}

export const readDraws = (page: Page) =>
  page.evaluate(() => (window as unknown as { __trailDraws: TrailDraws }).__trailDraws);

export const resetDraws = (page: Page) =>
  page.evaluate(() => {
    const draws = (window as unknown as { __trailDraws: TrailDraws }).__trailDraws;
    draws.fillRect = 0;
    draws.fills.length = 0;
  });

/** Pixels visíveis do canvas da trilha (alfa ≥ 64) e quantos fogem da cor `hex`. */
export const samplePixels = (page: Page, hex: string) =>
  page.evaluate((color) => {
    const canvas = document.querySelector<HTMLCanvasElement>('.pixel-trail-canvas');
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) {
      return { visible: 0, offColor: 0 };
    }
    const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(color.slice(i, i + 2), 16));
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
  }, hex);

/**
 * Cada estrela desenhada uma vez, pelo raio (o raio não muda na vida da estrela; arredondado, para
 * a conta `(x + r) - x` de cada quadro dar o mesmo número).
 */
export function uniqueStarRadii(draws: TrailDraws): number[] {
  return [...new Set(draws.fills.map((fill) => Math.round(fill.radius * 1000) / 1000))];
}

/**
 * Passa o ponteiro em `moves` passos de 30 px, com tempo entre eles para o rastro soltar uma estrela
 * por passo (no máximo 1 a cada 32 ms e 12 px, `PIXEL_TRAIL_DEFAULTS`).
 */
export async function sweepPointer(page: Page, moves: number): Promise<void> {
  const width = page.viewportSize()?.width ?? 800;
  // Vai e volta dentro da tela (o Pixel 5 tem 393 px de largura).
  const span = Math.max(60, width - 80);
  const xAt = (i: number) => {
    const d = (i * 30) % (2 * span);
    return 40 + (d <= span ? d : 2 * span - d);
  };
  await page.mouse.move(xAt(0), 260);
  await expect(page.locator('#pixel-trail-layer .pixel-trail-canvas')).toHaveCount(1);
  for (let i = 1; i <= moves; i++) {
    await page.mouse.move(xAt(i), 260 + (i % 2) * 20);
    await page.waitForTimeout(40); // espera-fixa: o rastro solta no máximo 1 estrela a cada 32 ms
  }
}
