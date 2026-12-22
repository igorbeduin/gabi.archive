import type { Page } from '@playwright/test';
import { openHomeMenu, settleHome } from './fixtures/settle';
import { expect, test } from './fixtures/test';

/**
 * Composição da Home como no Figma (tela `TELA INICIAL`, nó `1:5`, #352). As medidas são as da
 * issue, em px num quadro de 1920 × 1080, com a tolerância de ~10 px do aceite. Peça girada:
 * confere o centro da caixa do Figma (a rotação é em torno do centro).
 */

const TOLERANCE = 10;

type Box = { x: number; y: number; width: number; height: number };

/**
 * Caixa em px do quadro do Figma: a Home é apresentada na escala que cabe na janela, em torno do
 * centro do shell (#330, #769). Desfaz essa escala para comparar com as medidas de desenho; em
 * 1920 × 1080 ela é 1, e as medidas de desenho são as da tela.
 */
async function boxOf(page: Page, selector: string): Promise<Box> {
  const box = await page.locator(selector).first().boundingBox();
  if (!box) {
    throw new Error(`sem caixa: ${selector}`);
  }
  const { k, cx, cy } = await page.locator('[data-home-sections]').evaluate((el) => {
    const r = el.getBoundingClientRect();
    return {
      k: Number(el.getAttribute('data-home-scale') ?? '1'),
      cx: r.left + r.width / 2,
      cy: r.top + r.height / 2,
    };
  });
  const sx = 960 + (box.x - cx) / k;
  const sy = 540 + (box.y - cy) / k;
  return { x: sx, y: sy, width: box.width / k, height: box.height / k };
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
    // O layout de sempre é o estado "menu", depois de um gesto (#705).
    await openHomeMenu(page);
    // A composição do Figma a 0,85 da tela, no estado "menu" (#705; na #769 era 1). O `boxOf`
    // desfaz a escala: as medidas continuam as de desenho do Figma.
    await expect(page.locator('[data-home-sections]')).toHaveAttribute('data-home-scale', '0.85');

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

    // Retrato 869,42 × 869,42 girado 5,25° (camada `gif_foto`, #375): a caixa girada é a de
    // 945 × 945 em (497, −7) do Figma.
    const portrait = await boxOf(page, visual('main'));
    expectCenter(portrait, 497 + 945 / 2, -7 + 945 / 2, 'retrato');
    expectNear(portrait.width, 945, 'retrato largura girada');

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

    // Os dois rótulos são os desenhos do Figma (estrela + letras, #375), com texto de verdade desde
    // a #706: ARTISTA MULTIMÍDIA em 205 × 200 a partir de (137, 442), DESIGNER GRÁFICO em
    // 200 × 212 a partir de (372, 140). Fonte, tradução e comparação com a imagem de antes ficam no
    // `home-labels-text.spec.ts`.
    expectBox(
      await boxOf(page, `${item('text-artista')} [data-starred-label]`),
      { x: 137, y: 442, width: 205, height: 200 },
      'ARTISTA MULTIMÍDIA'
    );
    expectBox(
      await boxOf(page, `${item('text-designer')} [data-starred-label]`),
      { x: 372, y: 140, width: 200, height: 212 },
      'DESIGNER GRÁFICO'
    );
    for (const [id, text] of [
      ['text-designer', 'DESIGNER GRÁFICO'],
      ['text-artista', 'ARTISTA MULTIMÍDIA'],
    ] as const) {
      const label = page.locator(`${item(id)} .starred-label__text`);
      await expect(label).toHaveText(text);
      await expect(label).toBeVisible();
    }

    // Dica centrada, começando em y 866: Archivo Narrow 28 px com −5% de espaçamento (−1,4 px),
    // como no Figma, onde ela mede 489,6 de largura (#351, #375).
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
    const homeScale = Number(
      await page.locator('[data-home-sections]').getAttribute('data-home-scale')
    );
    expectNear(hintText.width / homeScale, 489.6, 'dica largura');
    await expect(hint).toHaveCSS('font-size', '28px');
    await expect(hint).toHaveCSS('letter-spacing', '-1.4px');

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
    // Da tela para o quadro: a escala da Home é em torno do centro do shell.
    const shellCy = await page
      .locator('[data-home-sections]')
      .evaluate((el) => el.getBoundingClientRect().top + el.getBoundingClientRect().height / 2);
    for (const [i, box] of linkBoxes.entries()) {
      expectNear(540 + (box.cy - shellCy) / homeScale, 938 + 149 / 2 - 8, `botão ${i} centro y`);
    }
    expectNear(linkBoxes[0].width / homeScale, 210, 'About me largura');
  });

  test('em 1920 × 1080: rótulos na posição e na entrelinha do Figma (#769, #705)', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto('/');
    await settleHome(page);
    // O layout de sempre é o estado "menu", depois de um gesto (#705).
    await openHomeMenu(page);

    // Medidas na tela, levadas ao quadro do Figma: desde a #705 o estado "menu" fica a 0,85 em
    // torno do centro (na #769 era a escala 1, e a tela era o quadro).
    const k = 0.85;
    await expect(page.locator('[data-home-sections]')).toHaveAttribute(
      'data-home-scale',
      String(k)
    );
    const lines = async (id: string) =>
      page.locator(`${item(id)} .starred-label__text`).evaluate((el, scale) => {
        const [first, second] = [...el.querySelectorAll('span')].map((span) =>
          span.getBoundingClientRect()
        );
        return {
          right: 960 + (el.getBoundingClientRect().right - 960) / scale,
          // Distância entre as linhas: de topo a topo da caixa de cada linha (a entrelinha).
          step: (second.top - first.top) / scale,
        };
      }, k);
    const artista = await lines('text-artista');
    const designer = await lines('text-designer');

    // O texto de ARTISTA MULTIMÍDIA termina por volta de x 330 de 1920, longe do chaveiro.
    expect(Math.abs(artista.right - 330), `fim do ARTISTA: ${artista.right}`).toBeLessThanOrEqual(
      4
    );
    // Entrelinha medida de base a base das maiúsculas no print do Figma em 1920 × 1080
    // (`TELA INICIAL`): 41 px no ARTISTA / MULTIMÍDIA e 44 px no DESIGNER / GRÁFICO.
    expect(Math.abs(artista.step - 41), `linhas do ARTISTA: ${artista.step}`).toBeLessThanOrEqual(
      2
    );
    expect(
      Math.abs(designer.step - 44),
      `linhas do DESIGNER: ${designer.step}`
    ).toBeLessThanOrEqual(2);
  });

  test('o retrato preenche a peça de 869,42 px, sem recorte (#29, #375)', async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto('/');
    await settleHome(page);
    // O layout de sempre é o estado "menu", depois de um gesto (#705).
    await openHomeMenu(page);

    // O `gabi.webp` transparente (#29) tem o enquadramento do GIF do Figma: ele ocupa a peça
    // inteira, que mede a camada `gif_foto` sem o giro.
    const sizes = await page
      .locator('[data-home-center-portrait]')
      .evaluate((img: HTMLImageElement) => {
        const piece = img.closest<HTMLElement>('[data-collage-editor-item]');
        // O retrato toca sozinho (#845): o canvas toma o lugar do poster depois do 1º quadro.
        const shown =
          img.parentElement?.querySelector<HTMLElement>('canvas.gif-playback__canvas') ?? img;
        return {
          width: shown.offsetWidth,
          height: shown.offsetHeight,
          piece: piece?.offsetWidth ?? 0,
        };
      });
    expectNear(sizes.piece, 869.42, 'peça do retrato');
    expectNear(sizes.width, sizes.piece, 'retrato largura da peça');
    expectNear(sizes.height, sizes.piece, 'retrato altura da peça');
  });

  test('em 1280 × 657, o menu fica numa linha só e dentro da tela', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 657 });
    await page.goto('/');
    await settleHome(page);
    // O layout de sempre é o estado "menu", depois de um gesto (#705).
    await openHomeMenu(page);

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

  test('em 1024 × 768 (landscape > $bp-tablet) o quadro do Figma de 1920 segue intacto (#312, #894)', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.goto('/');
    await settleHome(page);
    // O layout de sempre é o estado "menu", depois de um gesto (#705).
    await openHomeMenu(page);

    const scale = Number(
      await page.locator('[data-home-sections]').getAttribute('data-home-scale')
    );
    expect(scale).toBeLessThan(1);
    for (const id of ['hint', 'nav']) {
      const box = await boxOf(page, `[data-home-section="${id}"]`);
      expect(Math.abs(box.width - 1920), id).toBeLessThanOrEqual(TOLERANCE);
    }
  });
});
