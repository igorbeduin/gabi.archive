import type { Page } from '@playwright/test';
import { settleHome } from './fixtures/settle';
import { expect, test } from './fixtures/test';

/**
 * Retrato central da Home sem o fundo branco (#29): `gabi.webp` (WebP animado com alpha, vindo do
 * Figma) no lugar do `gabi.gif`, na Home de antes da #352. A peça mantém a largura; só some o
 * branco em volta do papel.
 */

/** No `gabi-poster.webp` antigo (480 × 480), o papel (pixels não brancos) ia de x 38 a 416. */
const OLD_PAPER_FRACTION = 378 / 480;

const portrait = '[data-home-center-portrait]';

async function wheelLoop(page: Page, deltaY: number) {
  await page.evaluate((dy) => {
    const w = window as unknown as { __portraitWheel?: number };
    const fire = () =>
      window.dispatchEvent(
        new WheelEvent('wheel', { deltaY: dy, bubbles: true, cancelable: true })
      );
    fire();
    w.__portraitWheel = window.setInterval(fire, 30);
  }, deltaY);
  return () =>
    page.evaluate(() => {
      window.clearInterval((window as unknown as { __portraitWheel?: number }).__portraitWheel);
    });
}

test.describe('Retrato central da Home (#29)', () => {
  test.beforeEach(async ({ page, isMobile }) => {
    test.skip(isMobile, 'as medidas da issue são as do desktop');
    await page.addInitScript(() => {
      localStorage.setItem('gabi-debug', '0');
    });
  });

  for (const viewport of [
    { width: 1280, height: 657 },
    { width: 1920, height: 1080 },
  ]) {
    test(`em ${viewport.width} × ${viewport.height}, o papel tem a largura de antes e a peça não muda`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      await page.goto('/');
      await settleHome(page);

      const measure = await page.locator(portrait).evaluate((img: HTMLImageElement) => {
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        const ctx = canvas.getContext('2d');
        ctx?.drawImage(img, 0, 0);
        const data = ctx?.getImageData(0, 0, canvas.width, canvas.height).data ?? [];
        // Colunas com algum pixel visível: o papel, já que em volta dele o arquivo é transparente.
        let minX = canvas.width;
        let maxX = -1;
        for (let i = 3; i < data.length; i += 4) {
          if ((data[i] ?? 0) > 128) {
            const x = ((i - 3) / 4) % canvas.width;
            minX = Math.min(minX, x);
            maxX = Math.max(maxX, x);
          }
        }
        const visual = img.closest<HTMLElement>('.collage-editable__visual');
        return {
          paperFraction: (maxX - minX + 1) / canvas.width,
          imgWidth: img.offsetWidth,
          pieceWidth: visual?.offsetWidth ?? 0,
        };
      });

      // O poster ocupa a peça inteira, como antes (largura do `.collage__main-img` intacta).
      expect(measure.imgWidth).toBe(measure.pieceWidth);
      // Papel na tela a ±2 % da largura do papel no arquivo antigo, na mesma peça.
      const oldPaper = measure.pieceWidth * OLD_PAPER_FRACTION;
      const newPaper = measure.pieceWidth * measure.paperFraction;
      expect(
        Math.abs(newPaper - oldPaper) / oldPaper,
        `papel ${newPaper.toFixed(1)} px para ${oldPaper.toFixed(1)} px`
      ).toBeLessThanOrEqual(0.02);
    });
  }

  test('em volta do papel aparece a colagem, não um fundo branco', async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto('/');
    await settleHome(page);

    // As outras peças da colagem não entram na amostra.
    await page.evaluate(() => {
      for (const el of document.querySelectorAll<HTMLElement>('[data-collage-editor-item]')) {
        if (!el.querySelector('[data-home-center-portrait]')) {
          el.style.visibility = 'hidden';
        }
      }
    });

    // Pontos na margem do arquivo, fora do papel (que começa a ~8 % da borda), já com a rotação
    // da peça: um marcador posicionado dentro do visual herda as mesmas transformações.
    const points = await page.locator(portrait).evaluate((img: HTMLImageElement) => {
      const visual = img.closest<HTMLElement>('.collage-editable__visual');
      if (!visual) {
        return [];
      }
      const result = [
        [0.03, 0.03],
        [0.03, 0.5],
        [0.97, 0.5],
        [0.5, 0.03],
        [0.5, 0.97],
      ].map(([u, v]) => {
        const marker = document.createElement('span');
        marker.style.cssText = `position:absolute;left:${(u ?? 0) * 100}%;top:${(v ?? 0) * 100}%;width:1px;height:1px;`;
        visual.appendChild(marker);
        const box = marker.getBoundingClientRect();
        marker.remove();
        return { x: Math.round(box.left), y: Math.round(box.top) };
      });
      return result.filter(
        (p) => p.x >= 8 && p.y >= 8 && p.x < innerWidth - 8 && p.y < innerHeight - 8
      );
    });
    expect(points.length).toBeGreaterThanOrEqual(4);

    const shoot = () =>
      Promise.all(
        points.map((p) =>
          page.screenshot({ clip: { x: p.x - 4, y: p.y - 4, width: 9, height: 9 } })
        )
      );
    const withPortrait = await shoot();
    await page.locator(portrait).evaluate((img: HTMLImageElement) => {
      img.style.visibility = 'hidden';
    });
    const withoutPortrait = await shoot();

    for (const [i, point] of points.entries()) {
      expect(
        withPortrait[i]?.equals(withoutPortrait[i] as Buffer),
        `ponto ${JSON.stringify(point)}: o retrato cobre o que está atrás (fundo branco)`
      ).toBe(true);
    }
  });

  test('o WebP toca no scroll, com alpha, e para no quadro atual', async ({ page }) => {
    await page.goto('/');
    await settleHome(page);

    const playback = page.locator(portrait).locator('xpath=ancestor::*[@data-gif-playback][1]');
    const canvas = playback.locator('canvas.gif-playback__canvas');

    const stop = await wheelLoop(page, 120);
    try {
      await expect(canvas).toBeVisible({ timeout: 8000 });

      const readCanvas = () =>
        canvas.evaluate((el: HTMLCanvasElement) => {
          const data = el.getContext('2d')?.getImageData(0, 0, el.width, el.height).data;
          let hash = 0;
          if (data) {
            for (let i = 0; i < data.length; i += 4099) {
              hash = (hash * 31 + (data[i] ?? 0)) >>> 0;
            }
          }
          const alphaAt = (x: number, y: number) => data?.[(y * el.width + x) * 4 + 3] ?? -1;
          return {
            width: el.width,
            height: el.height,
            corner: alphaAt(4, 4),
            middle: alphaAt(Math.floor(el.width / 2), Math.floor(el.height / 2)),
            hash,
          };
        });

      await expect.poll(async () => (await readCanvas()).middle, { timeout: 8000 }).toBe(255);
      const first = await readCanvas();
      expect(first).toMatchObject({ width: 960, height: 960, corner: 0 });

      // Tocando: o quadro muda enquanto o scroll continua.
      await expect
        .poll(async () => (await readCanvas()).hash, { timeout: 5000 })
        .not.toBe(first.hash);

      // Parado (idle 150 ms depois do último wheel): o quadro atual fica.
      await stop();
      await expect(playback).toHaveAttribute('data-gif-playing', 'false', { timeout: 3000 });
      await page.waitForTimeout(300); // espera-fixa: deixa pintar um quadro já pedido ao decodificador
      const frozen = (await readCanvas()).hash;
      await page.waitForTimeout(700); // espera-fixa: o objeto do teste é o quadro não mudar parado
      expect((await readCanvas()).hash).toBe(frozen);
    } finally {
      await stop().catch(() => {});
    }
  });
});
