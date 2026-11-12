import type { Page } from '@playwright/test';
import { settleHome } from './fixtures/settle';
import { expect, test } from './fixtures/test';

/**
 * Composição da Home como no Figma (tela `TELA INICIAL`, nó `1:5`, #352). As medidas são as da
 * issue, em px num quadro de 1920 × 1080, com a tolerância de ~10 px do aceite. Peça girada:
 * confere o centro da caixa do Figma (a rotação é em torno do centro).
 */

const TOLERANCE = 10;

type Box = { x: number; y: number; width: number; height: number };

async function boxOf(page: Page, selector: string): Promise<Box> {
  const box = await page.locator(selector).first().boundingBox();
  if (!box) {
    throw new Error(`sem caixa: ${selector}`);
  }
  return box;
}

function expectNear(actual: number, expected: number, label: string) {
  expect(Math.abs(actual - expected), `${label}: ${actual} para ${expected}`).toBeLessThanOrEqual(
    TOLERANCE
  );
}

function expectBox(box: Box, expected: Box, label: string) {
  expectNear(box.x, expected.x, `${label} x`);
  expectNear(box.y, expected.y, `${label} y`);
  expectNear(box.width, expected.width, `${label} largura`);
  expectNear(box.height, expected.height, `${label} altura`);
}

function expectCenter(box: Box, cx: number, cy: number, label: string) {
  expectNear(box.x + box.width / 2, cx, `${label} centro x`);
  expectNear(box.y + box.height / 2, cy, `${label} centro y`);
}

const item = (id: string) => `[data-collage-editor-item="${id}"]`;
const visual = (id: string) => `${item(id)} .collage-editable__visual`;

test.describe('Home como no Figma (#352, #375)', () => {
  test.beforeEach(async ({ page, isMobile }) => {
    test.skip(isMobile, 'o quadro do Figma é o do desktop');
    await page.addInitScript(() => {
      localStorage.setItem('gabi-debug', '0');
    });
  });

  test('em 1920 × 1080, as peças ficam nas posições e tamanhos do Figma', async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto('/');
    await settleHome(page);
    await expect(page.locator('[data-home-sections]')).toHaveAttribute('data-home-scale', '1');

    // A composição ocupa o quadro inteiro: colagem, dica e menu sem margem nem espaço entre si.
    expectBox(
      await boxOf(page, '[data-home-section="stage"]'),
      {
        x: 0,
        y: 0,
        width: 1920,
        height: 866,
      },
      'colagem'
    );
    expectNear((await boxOf(page, '[data-home-section="hint"]')).y, 866, 'dica');
    expectNear((await boxOf(page, '[data-home-section="nav"]')).y, 938, 'menu');

    // Retrato 945 × 945 girado 5,25°: a caixa girada tem 945 × (cos + sen) ≈ 1028.
    const portrait = await boxOf(page, visual('main'));
    expectCenter(portrait, 497 + 945 / 2, -7 + 945 / 2, 'retrato');
    expectNear(portrait.width, 1028, 'retrato largura girada');

    // Flor 438 × 547 girada −11,99°, dentro da caixa 542 × 626 em (1280, 246).
    expectBox(
      await boxOf(page, visual('polaroid')),
      {
        x: 1280,
        y: 246,
        width: 542,
        height: 626,
      },
      'flor'
    );

    // "Gabi" em pérolas: a área visível da camada `GABI_brilho`, 334,07 × 207,16 antes do giro,
    // centrada em (1416,05, 137) (#375).
    const pearls = await boxOf(page, item('g'));
    expectCenter(pearls, 1416.05, 137, 'Gabi em pérolas');
    expectNear(pearls.width, 334.07, 'Gabi em pérolas largura');
    expectNear(pearls.height, 207.16, 'Gabi em pérolas altura');

    // Chaveiro: a imagem da camada `chaveiro` em 540 × 540 a partir de (278,8, 350), espelhada na
    // horizontal (#375).
    const keychain = await boxOf(page, item('chaveiro'));
    expectBox(keychain, { x: 278.8, y: 350, width: 540, height: 540 }, 'chaveiro');
    await expect(page.locator('[data-home-chaveiro-mirror]')).toHaveCSS(
      'transform',
      'matrix(-1, 0, 0, 1, 0, 0)'
    );

    // Estrela prateada: o quadro de 586 × 586 em (1485, 175); a estrela visível é 117 × 113 em
    // (407, 320) do quadro de 1080 do arquivo.
    const k = 586 / 1080;
    expectBox(
      await boxOf(page, item('star-right-gif')),
      {
        x: 1485 + 407 * k,
        y: 175 + 320 * k,
        width: 117 * k,
        height: 113 * k,
      },
      'estrela prateada'
    );

    // Os dois rótulos são as imagens do Figma (estrela + letras, #375): ARTISTA MULTIMÍDIA em
    // 205 × 200 a partir de (137, 442), DESIGNER GRÁFICO em 200 × 212 a partir de (372, 140). O
    // texto continua no DOM para leitor de tela.
    expectBox(
      await boxOf(page, `${item('text-artista')} .starred-label__image`),
      { x: 137, y: 442, width: 205, height: 200 },
      'ARTISTA MULTIMÍDIA'
    );
    expectBox(
      await boxOf(page, `${item('text-designer')} .starred-label__image`),
      { x: 372, y: 140, width: 200, height: 212 },
      'DESIGNER GRÁFICO'
    );
    for (const [id, text] of [
      ['text-designer', 'DESIGNER GRÁFICO'],
      ['text-artista', 'ARTISTA MULTIMÍDIA'],
    ] as const) {
      const label = page.locator(`${item(id)} .starred-label__text`);
      await expect(label).toHaveText(text);
      await expect(label).toHaveClass(/visually-hidden/);
      expect((await label.boundingBox())?.width ?? 0).toBeLessThanOrEqual(1);
      await expect(page.locator(`${item(id)} .starred-label__image`)).toHaveAttribute(
        'aria-hidden',
        'true'
      );
    }

    // Dica centrada, começando em y 866. No Figma ela mede 489,6 de largura (Archivo Narrow
    // 28 px); com a fonte atual, 23 px dá a mesma largura (#375).
    const hint = page.locator('[data-home-section="hint"] .text-composition__body');
    const hintBox = await boxOf(page, '[data-home-section="hint"] .text-composition__body');
    expectNear(hintBox.y, 866, 'dica y');
    const hintText = await hint.evaluate((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      const r = range.getBoundingClientRect();
      return { center: r.left + r.width / 2, width: r.width };
    });
    expectNear(hintText.center, 960, 'dica centro');
    expectNear(hintText.width, 489.6, 'dica largura');
    await expect(hint).toHaveCSS('font-size', '23px');
    await expect(hint).toHaveCSS('letter-spacing', '-1.15px');

    // Botões numa linha na faixa de y 938 com 149 de altura, 8 px acima do centro (1012,5), como
    // as letras do Figma (#375); Colagens entre Archive e Branding; About me com ~210 de largura.
    const links = page.locator('.collage__nav a');
    await expect(links).toHaveText([
      /About me/,
      /Archive/,
      /Colagens/,
      /Branding/,
      /Trabalhos\s*Selecionados/,
      /Contato/,
    ]);
    const linkBoxes = await links.evaluateAll((els) =>
      els.map((el) => {
        const r = el.getBoundingClientRect();
        return { cy: r.top + r.height / 2, width: r.width };
      })
    );
    for (const [i, box] of linkBoxes.entries()) {
      expectNear(box.cy, 938 + 149 / 2 - 8, `botão ${i} centro y`);
    }
    expectNear(linkBoxes[0].width, 210, 'About me largura');
  });

  test('o retrato preenche a peça, sem a moldura branca do arquivo', async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto('/');
    await settleHome(page);

    // Pontos perto dos quatro cantos da peça (girada em torno do centro): com a moldura, eles
    // caem no branco do `gabi-poster.webp`.
    const corners = await page.locator(item('main')).evaluate((el: HTMLElement) => {
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      const left = Number.parseFloat(el.style.left);
      const top = Number.parseFloat(el.style.top);
      const deg = Number(el.dataset.rotation ?? 0);
      const rad = (deg * Math.PI) / 180;
      const cx = left + w / 2;
      const cy = top + h / 2;
      const inset = 0.06;
      return [
        [inset, inset],
        [1 - inset, inset],
        [inset, 1 - inset],
        [1 - inset, 1 - inset],
      ]
        .map(([u, v]) => {
          const dx = (u - 0.5) * w;
          const dy = (v - 0.5) * h;
          return {
            x: Math.round(cx + dx * Math.cos(rad) - dy * Math.sin(rad)),
            y: Math.round(cy + dx * Math.sin(rad) + dy * Math.cos(rad)),
          };
        })
        .filter((p) => p.y >= 8 && p.y < 860);
    });
    expect(corners.length).toBeGreaterThanOrEqual(2);

    // As outras peças por cima do retrato não entram na amostra.
    await page.evaluate(() => {
      for (const el of document.querySelectorAll<HTMLElement>('[data-collage-editor-item]')) {
        if (el.dataset.collageEditorItem !== 'main') {
          el.style.visibility = 'hidden';
        }
      }
    });

    for (const corner of corners) {
      const shot = await page.screenshot({
        clip: { x: corner.x - 4, y: corner.y - 4, width: 9, height: 9 },
      });
      const mean = await page.evaluate(async (b64) => {
        const img = new Image();
        img.src = `data:image/png;base64,${b64}`;
        await img.decode();
        const canvas = document.createElement('canvas');
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          return 255;
        }
        ctx.drawImage(img, 0, 0);
        const data = ctx.getImageData(0, 0, img.width, img.height).data;
        let sum = 0;
        for (let i = 0; i < data.length; i += 4) {
          sum += (data[i] + data[i + 1] + data[i + 2]) / 3;
        }
        return sum / (data.length / 4);
      }, shot.toString('base64'));
      expect(
        mean,
        `canto ${JSON.stringify(corner)} branco (moldura) ou fundo da página`
      ).toBeLessThan(235);
    }
  });

  test('em 1280 × 657, o menu fica numa linha só e dentro da tela', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 657 });
    await page.goto('/');
    await settleHome(page);

    const links = await page.locator('.collage__nav a').evaluateAll((els) =>
      els.map((el) => {
        const r = el.getBoundingClientRect();
        return {
          left: r.left,
          right: r.right,
          top: r.top,
          bottom: r.bottom,
          cy: r.top + r.height / 2,
        };
      })
    );
    expect(links.length).toBe(6);
    for (const link of links) {
      expect(Math.abs(link.cy - links[0].cy), JSON.stringify(link)).toBeLessThanOrEqual(2);
      expect(link.left).toBeGreaterThanOrEqual(0);
      expect(link.right).toBeLessThanOrEqual(1280);
      expect(link.bottom).toBeLessThanOrEqual(657);
    }
  });

  test('em 768 px (sem a escala da #330), dica e menu ficam na largura da janela', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 768, height: 1024 });
    await page.goto('/');
    await settleHome(page);

    for (const id of ['hint', 'nav']) {
      const box = await boxOf(page, `[data-home-section="${id}"]`);
      expect(box.width, id).toBeLessThanOrEqual(768);
    }
  });
});
