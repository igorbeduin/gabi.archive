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

test.describe('Home como no Figma (#352)', () => {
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

    // "Gabi" em pérolas, centrado na caixa 591 × 591 em (1117, −168).
    const pearls = await boxOf(page, item('g'));
    expectCenter(pearls, 1117 + 591 / 2, -168 + 591 / 2, 'Gabi em pérolas');
    expectNear(pearls.width, 591, 'Gabi em pérolas largura');

    // Chaveiro na caixa 538 × 538 em (281, 350), espelhado na horizontal.
    const keychain = await boxOf(page, item('chaveiro'));
    expectCenter(keychain, 281 + 538 / 2, 350 + 538 / 2, 'chaveiro');
    expectNear(keychain.width, 538, 'chaveiro largura');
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

    // ARTISTA MULTIMÍDIA com a estrela em 205 × 200; DESIGNER GRÁFICO sob a estrela de 200 px
    // em (372, 140) (decisão do dono na #352).
    expectBox(
      await boxOf(page, item('text-artista')),
      {
        x: 137,
        y: 442,
        width: 205,
        height: 200,
      },
      'ARTISTA MULTIMÍDIA'
    );
    const designerStar = await boxOf(page, `${item('text-designer')} .starred-label__star`);
    expectNear(designerStar.x, 372, 'estrela do DESIGNER x');
    expectNear(designerStar.y, 140, 'estrela do DESIGNER y');
    expectNear(designerStar.width, 200, 'estrela do DESIGNER largura');
    const designerText = await boxOf(page, `${item('text-designer')} .starred-label__text`);
    expect(designerText.y).toBeGreaterThanOrEqual(designerStar.y + designerStar.height);

    // Dica centrada, começando em y 866, no corpo do Figma (28 px, −1,4 px), com a fonte atual.
    const hint = page.locator('[data-home-section="hint"] .text-composition__body');
    const hintBox = await boxOf(page, '[data-home-section="hint"] .text-composition__body');
    expectNear(hintBox.y, 866, 'dica y');
    const hintText = await hint.evaluate((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      const r = range.getBoundingClientRect();
      return { center: r.left + r.width / 2 };
    });
    expectNear(hintText.center, 960, 'dica centro');
    await expect(hint).toHaveCSS('font-size', '28px');
    await expect(hint).toHaveCSS('letter-spacing', '-1.4px');

    // Botões numa linha em y 938 com 149 de altura (centro em 1012,5), Colagens entre Archive e
    // Branding; About me com ~210 de largura.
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
      expectNear(box.cy, 938 + 149 / 2, `botão ${i} centro y`);
    }
    expectNear(linkBoxes[0].width, 210, 'About me largura');
  });

  test('o retrato preenche a peça e mostra o que está atrás em volta do papel (#29)', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto('/');
    await settleHome(page);

    // O poster ocupa a peça inteira (sem o recorte da #352) e tem 945 × 945, a caixa do Figma.
    const poster = page.locator('[data-home-center-portrait]');
    const sizes = await poster.evaluate((img: HTMLImageElement) => {
      const piece = img.closest<HTMLElement>('[data-collage-editor-item]');
      return {
        natural: img.naturalWidth,
        width: img.offsetWidth,
        height: img.offsetHeight,
        piece: piece?.offsetWidth ?? 0,
      };
    });
    expect(sizes.natural).toBe(945);
    expectNear(sizes.width, sizes.piece, 'retrato largura da peça');
    expectNear(sizes.height, sizes.piece, 'retrato altura da peça');

    // Pontos na margem da peça (girada em torno do centro), fora do papel, que começa a ~8% da
    // borda: com o fundo transparente, a tela ali é a mesma com e sem o retrato.
    const corners = await page.locator(item('main')).evaluate((el: HTMLElement) => {
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      const left = Number.parseFloat(el.style.left);
      const top = Number.parseFloat(el.style.top);
      const deg = Number(el.dataset.rotation ?? 0);
      const rad = (deg * Math.PI) / 180;
      const cx = left + w / 2;
      const cy = top + h / 2;
      return [
        [0.03, 0.2],
        [0.03, 0.5],
        [0.97, 0.2],
        [0.97, 0.5],
        [0.5, 0.03],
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
    expect(corners.length).toBeGreaterThanOrEqual(3);

    // As outras peças por cima do retrato não entram na amostra.
    await page.evaluate(() => {
      for (const el of document.querySelectorAll<HTMLElement>('[data-collage-editor-item]')) {
        if (el.dataset.collageEditorItem !== 'main') {
          el.style.visibility = 'hidden';
        }
      }
    });

    const shoot = () =>
      Promise.all(
        corners.map((corner) =>
          page.screenshot({ clip: { x: corner.x - 4, y: corner.y - 4, width: 9, height: 9 } })
        )
      );
    const withPortrait = await shoot();
    await page.locator(item('main')).evaluate((el: HTMLElement) => {
      el.style.visibility = 'hidden';
    });
    const withoutPortrait = await shoot();

    for (const [i, corner] of corners.entries()) {
      expect(
        withPortrait[i]?.equals(withoutPortrait[i] as Buffer),
        `canto ${JSON.stringify(corner)}: o retrato cobre o fundo (moldura ou fundo opaco)`
      ).toBe(true);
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
