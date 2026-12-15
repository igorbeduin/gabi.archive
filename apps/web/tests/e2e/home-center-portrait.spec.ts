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

/**
 * Largura da peça (`offsetWidth` do `.collage-editable__visual`, sem o giro nem a escala da Home)
 * por viewport, medida antes do `srcset` do poster (#390): 869,42 px do Figma (#375) arredondados.
 */
const PIECE_WIDTH_BY_VIEWPORT = [
  { width: 1280, height: 657, pieceWidth: 869 },
  { width: 1920, height: 1080, pieceWidth: 869 },
];

/** Assinatura do quadro pintado no canvas do retrato, com o alpha do canto e do meio. */
function readPortraitCanvas(page: Page) {
  return page
    .locator(portrait)
    .locator('xpath=ancestor::*[@data-gif-playback][1]')
    .locator('canvas.gif-playback__canvas')
    .evaluate((el: HTMLCanvasElement) => {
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
}

/** Simula a troca de aba: o `visibilityState` do documento e o evento que o acompanha. */
async function setTabVisibility(page: Page, state: 'visible' | 'hidden') {
  await page.evaluate((next) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: next });
    document.dispatchEvent(new Event('visibilitychange'));
  }, state);
}

test.describe('Retrato central da Home (#29)', () => {
  test.beforeEach(async ({ page, isMobile }) => {
    test.skip(isMobile, 'as medidas da issue são as do desktop');
    await page.addInitScript(() => {
      localStorage.setItem('gabi-debug', '0');
    });
  });

  for (const { pieceWidth, ...viewport } of PIECE_WIDTH_BY_VIEWPORT) {
    test(`em ${viewport.width} × ${viewport.height}, o papel tem a largura de antes e a peça não muda`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      await page.goto('/');
      await settleHome(page);

      const measure = await page.locator(portrait).evaluate(async (img: HTMLImageElement) => {
        // Com `srcset` por largura (#390), o `naturalWidth` do `<img>` vem corrigido pelo
        // `sizes`: os pixels do arquivo vêm de uma cópia do poster escolhido.
        const file = new Image();
        file.src = img.currentSrc || img.src;
        await file.decode();
        const canvas = document.createElement('canvas');
        canvas.width = file.naturalWidth;
        canvas.height = file.naturalHeight;
        const ctx = canvas.getContext('2d');
        ctx?.drawImage(file, 0, 0);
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
        // O retrato toca sozinho (#845): depois do primeiro quadro, quem aparece é o canvas, e o
        // `<img>` fica escondido; mede-se o que está na tela.
        const shown =
          img.parentElement?.querySelector<HTMLElement>('canvas.gif-playback__canvas') ?? img;
        return {
          paperFraction: (maxX - minX + 1) / canvas.width,
          imgWidth: shown.offsetWidth,
          pieceWidth: visual?.offsetWidth ?? 0,
        };
      });

      // A peça tem a largura fixa de antes, e o poster a ocupa inteira.
      expect(measure.pieceWidth).toBe(pieceWidth);
      expect(measure.imgWidth).toBe(pieceWidth);
      // Papel na tela a ±2 % da largura do papel no arquivo antigo, na mesma peça.
      const oldPaper = pieceWidth * OLD_PAPER_FRACTION;
      const newPaper = pieceWidth * measure.paperFraction;
      expect(
        Math.abs(newPaper - oldPaper) / oldPaper,
        `papel ${newPaper.toFixed(1)} px para ${oldPaper.toFixed(1)} px`
      ).toBeLessThanOrEqual(0.02);
    });
  }

  /**
   * Qual poster o `srcset` por largura escolhe (#390), com o `sizes` da largura da peça na tela.
   * Desde a #769 (sem o fator de 0,85) a peça em 1280 × 657 mede ~529 px (`80.6vh`), mais que os
   * 480 px do arquivo menor: o navegador pega o de 960. O de 480 vale até a peça caber nele, como
   * em 1024 × 576 (~464 px).
   */
  const posterCases = [
    { dpr: 1, viewport: { width: 1024, height: 576 }, file: 'gabi-poster-480.webp', natural: 480 },
    { dpr: 1, viewport: { width: 1280, height: 657 }, file: 'gabi-poster.webp', natural: 960 },
    { dpr: 1, viewport: { width: 1920, height: 1080 }, file: 'gabi-poster.webp', natural: 960 },
    { dpr: 2, viewport: { width: 1280, height: 657 }, file: 'gabi-poster.webp', natural: 960 },
  ];

  for (const { dpr, viewport, file, natural } of posterCases) {
    test.describe(`em DPR ${dpr}`, () => {
      test.use({ deviceScaleFactor: dpr, viewport });

      test(`em ${viewport.width} × ${viewport.height}, o poster baixado é o ${file} (#390)`, async ({
        page,
      }) => {
        await page.goto('/');
        await settleHome(page);

        const img = page.locator(portrait);
        await expect(img).toHaveAttribute('src', /\/images\/gabi-poster\.webp$/);
        await expect(img).toHaveAttribute('fetchpriority', 'high');
        await expect
          .poll(() => img.evaluate((el: HTMLImageElement) => el.currentSrc))
          .toMatch(new RegExp(`/images/${file.replace('.', '\\.')}$`));
        // Só o poster escolhido foi baixado, e ele tem a largura esperada em pixels do arquivo (o
        // `naturalWidth` do `<img>` vem corrigido pelo `sizes`, então mede-se uma cópia).
        const downloaded = await page.evaluate(() =>
          performance
            .getEntriesByType('resource')
            .map((entry) => new URL(entry.name).pathname)
            .filter((path) => /^\/images\/gabi-poster(-480)?\.webp$/.test(path))
        );
        expect(downloaded).toEqual([`/images/${file}`]);
        const fileWidth = await img.evaluate(async (el: HTMLImageElement) => {
          const copy = new Image();
          copy.src = el.currentSrc;
          await copy.decode();
          return copy.naturalWidth;
        });
        expect(fileWidth).toBe(natural);
      });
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
    // Esconde o retrato inteiro: o poster e o canvas em que ele toca (#845).
    await page.locator(portrait).evaluate((img: HTMLImageElement) => {
      const playback = img.closest<HTMLElement>('[data-gif-playback]') ?? img;
      playback.style.visibility = 'hidden';
    });
    const withoutPortrait = await shoot();

    for (const [i, point] of points.entries()) {
      expect(
        withPortrait[i]?.equals(withoutPortrait[i] as Buffer),
        `ponto ${JSON.stringify(point)}: o retrato cobre o que está atrás (fundo branco)`
      ).toBe(true);
    }
  });

  test('o WebP toca sozinho, sem scroll, com alpha, e segue tocando com a página parada (#845)', async ({
    page,
  }) => {
    await page.goto('/');
    await settleHome(page);

    const playback = page.locator(portrait).locator('xpath=ancestor::*[@data-gif-playback][1]');
    const canvas = playback.locator('canvas.gif-playback__canvas');

    // Nenhum wheel: o retrato decodifica depois do `load`, num momento ocioso, e toca.
    await expect(canvas).toBeVisible({ timeout: 10_000 });
    await expect(playback).toHaveAttribute('data-gif-playing', 'true');

    await expect
      .poll(async () => (await readPortraitCanvas(page)).middle, { timeout: 8000 })
      .toBe(255);
    const first = await readPortraitCanvas(page);
    expect(first).toMatchObject({ width: 960, height: 960, corner: 0 });

    // Com a página parada, o quadro segue mudando (quadros de 200 ms), volta após volta.
    let previous = first.hash;
    for (let round = 0; round < 3; round += 1) {
      const before = previous;
      await expect
        .poll(async () => (await readPortraitCanvas(page)).hash, { timeout: 5000 })
        .not.toBe(before);
      previous = (await readPortraitCanvas(page)).hash;
    }
    await expect(playback).toHaveAttribute('data-gif-playing', 'true');
  });

  test('com a aba oculta o retrato pausa no quadro atual e volta ao voltar a aba (#845)', async ({
    page,
  }) => {
    await page.goto('/');
    await settleHome(page);
    const playback = page.locator(portrait).locator('xpath=ancestor::*[@data-gif-playback][1]');
    await expect(playback.locator('canvas.gif-playback__canvas')).toBeVisible({ timeout: 10_000 });
    await expect(playback).toHaveAttribute('data-gif-playing', 'true');

    await setTabVisibility(page, 'hidden');
    await expect(playback).toHaveAttribute('data-gif-playing', 'false');
    await page.waitForTimeout(300); // espera-fixa: deixa pintar um quadro já pedido ao decodificador
    const frozen = (await readPortraitCanvas(page)).hash;
    await page.waitForTimeout(700); // espera-fixa: o objeto do teste é o quadro não mudar parado
    expect((await readPortraitCanvas(page)).hash).toBe(frozen);

    await setTabVisibility(page, 'visible');
    await expect(playback).toHaveAttribute('data-gif-playing', 'true');
    await expect
      .poll(async () => (await readPortraitCanvas(page)).hash, { timeout: 5000 })
      .not.toBe(frozen);
  });

  test('com prefers-reduced-motion o retrato fica no poster (#845)', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    await settleHome(page);

    const img = page.locator(portrait);
    const playback = img.locator('xpath=ancestor::*[@data-gif-playback][1]');
    // Passa do teto do `requestIdleCallback` (2 s) que, sem a preferência, ligaria o retrato.
    await page.waitForTimeout(2500); // espera-fixa: provar que o retrato não liga exige deixar o tempo passar

    await expect(playback).toHaveAttribute('data-gif-playing', 'false');
    await expect(playback.locator('canvas.gif-playback__canvas')).toHaveCount(0);
    await expect(img).toHaveAttribute('src', /gabi-poster\.webp/);
    await expect(img).toBeVisible();
  });
});
