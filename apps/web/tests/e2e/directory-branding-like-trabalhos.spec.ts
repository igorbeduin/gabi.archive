import type { Page } from '@playwright/test';
import { pixelInk, textInk } from './fixtures/directory';
import { settlePage } from './fixtures/settle';
import { expect, test } from './fixtures/test';

/**
 * A lista do Branding igual à do Trabalhos e as letras das duas menos apertadas (#775):
 *
 * - em qualquer largura, o Branding mostra o número antes (`01. Langart`), com o texto alinhado à
 *   esquerda, e cada linha fica no mesmo lugar e com as mesmas medidas da linha do Trabalhos (o
 *   começo do número, o começo do título, a base do texto e a letra);
 * - o título e o número da lista têm um espaçamento entre letras próprio, mais aberto que o -5% do
 *   resto do site: no desktop, `0em`, e a 1920 × 1080 a tinta de "Fylhas do Dragão" fica perto da
 *   largura da tela `selected works` do Figma (421 px do quadro, medidos no print); fora do
 *   desktop, onde falta largura, -0.04em (a `directory-figma-layout` confere que nada passa da
 *   tela, de 320 a 1024 px).
 *
 * O hover (cor do case, fundo) e a área de hover encostada (#527) têm as próprias specs
 * (`m6-06-portfolio-pages`, `directory-text-color`, `corner-accent-color`), que rodam nas duas listas.
 */

/** "Fylhas do Dragão" na tela `selected works` do Figma, da inicial ao til, em px de 1920. */
const FIGMA_FYLHAS_WIDTH = 421;
/** O texto do Figma é mais largo que a Archivo Narrow: até 6% de diferença. */
const FIGMA_TOLERANCE = 0.06 * FIGMA_FYLHAS_WIDTH;

const BRANDING_TITLES = ['Langart', 'Leticila Piercer', 'Catarine Camargo'];

type Row = {
  number: string;
  numberLeft: number;
  titleLeft: number;
  baseline: number;
  fontSize: number;
  /** Espaçamento entre letras / tamanho da letra, no número e nos dois spans do título. */
  spacing: number[];
};

async function measureRows(page: Page): Promise<Row[]> {
  const triggers = page.locator('.directory > .video-hover-trigger');
  const numbers = await textInk(triggers.locator('.project-card__number'));
  const titles = await textInk(triggers.locator('.project-card__title .halo-title__fill'));
  const rows = await triggers.evaluateAll((els) =>
    els.map((trigger) => {
      const ratio = (el: Element) => {
        const css = getComputedStyle(el);
        // `0em` sai como `normal` no Chromium.
        const spacing = css.letterSpacing === 'normal' ? 0 : Number.parseFloat(css.letterSpacing);
        return spacing / Number.parseFloat(css.fontSize);
      };
      const number = trigger.querySelector('.project-card__number') as HTMLElement;
      const title = trigger.querySelector('.project-card__title .halo-title__fill') as HTMLElement;
      const probe = document.createElement('span');
      probe.style.cssText = 'display:inline-block;width:0;height:0';
      number.appendChild(probe);
      const baseline = probe.getBoundingClientRect().bottom;
      probe.remove();
      return {
        number: number.textContent?.trim() ?? '',
        baseline,
        fontSize: Number.parseFloat(getComputedStyle(number).fontSize),
        spacing: [
          ratio(number),
          ratio(title.querySelector('.dynamic-title__pixel') as Element),
          ratio(title.querySelector('.dynamic-title__display') as Element),
        ],
      };
    })
  );
  return rows.map((row, i) => ({
    ...row,
    numberLeft: numbers[i].left,
    titleLeft: titles[i].left,
  }));
}

async function rowsOf(page: Page, path: string) {
  await page.goto(path);
  await settlePage(page);
  const rows = await measureRows(page);
  expect(rows).toHaveLength(3);
  return rows;
}

function expectNear(actual: number, expected: number, label: string, tolerance = 1) {
  expect(
    Math.abs(actual - expected),
    `${label}: ${actual.toFixed(1)} para ${expected.toFixed(1)}`
  ).toBeLessThanOrEqual(tolerance);
}

/**
 * Linha `n` do Branding igual à do Trabalhos: número antes do título, mesmo começo do número e do
 * título, mesma base e letra, e o mesmo espaçamento entre letras, mais aberto que `minSpacing`.
 */
function expectRowLikeTrabalhos(row: Row, ref: Row, n: number, minSpacing: number) {
  expect(row.numberLeft, `linha ${n}: número antes do título`).toBeLessThan(row.titleLeft);
  expectNear(row.numberLeft, ref.numberLeft, `começo do número ${n}`);
  expectNear(row.titleLeft, ref.titleLeft, `começo do título ${n}`);
  expectNear(row.baseline, ref.baseline, `base do texto ${n}`);
  expectNear(row.fontSize, ref.fontSize, `letra ${n}`, 0.5);
  for (const [j, spacing] of [...row.spacing, ...ref.spacing].entries()) {
    expect(spacing, `espaçamento ${j} da linha ${n}`).toBeGreaterThan(minSpacing);
  }
  for (const [j, spacing] of row.spacing.entries()) {
    expectNear(
      spacing,
      ref.spacing[j],
      `espaçamento ${j} da linha ${n} igual ao do Trabalhos`,
      0.001
    );
  }
}

/** Largura da tinta (px escuros) do título da 1ª linha, com as outras linhas e a linha fina escondidas. */
async function firstTitleInkWidth(page: Page): Promise<number> {
  await page.addStyleTag({
    content:
      '.directory > .video-hover-trigger::before { visibility: hidden !important; } .directory > .video-hover-trigger:not(:first-of-type), .directory .project-card__number, .directory .project-card__year { visibility: hidden !important; }',
  });
  const box = await page
    .locator('.directory > .video-hover-trigger')
    .first()
    .locator('.project-card__title')
    .boundingBox();
  if (!box) {
    throw new Error('título sem caixa');
  }
  const viewport = page.viewportSize() ?? { width: 0, height: 0 };
  const left = Math.max(0, Math.floor(box.x - 40));
  const right = Math.min(viewport.width, Math.ceil(box.x + box.width + 40));
  const top = Math.max(0, Math.floor(box.y - 20));
  const bottom = Math.min(viewport.height, Math.ceil(box.y + box.height + 20));
  const ink = await pixelInk(page, { x: left, y: top, width: right - left, height: bottom - top });
  if (!ink) {
    throw new Error('título sem tinta');
  }
  return ink.right - ink.left;
}

const VIEWPORTS = [
  { width: 1920, height: 1080 },
  { width: 1280, height: 720 },
  // Tablet e celular.
  { width: 1024, height: 768 },
  { width: 768, height: 1024 },
  { width: 390, height: 844 },
  { width: 320, height: 640 },
];

test.describe('Branding com a lista do Trabalhos, letras menos apertadas (#775)', () => {
  test.beforeEach(({ isMobile }) => {
    test.skip(isMobile, 'a largura é a do setViewportSize');
  });

  for (const viewport of VIEWPORTS) {
    for (const locale of ['', '/en']) {
      test(`${locale}/branding igual a ${locale}/trabalhos em ${viewport.width} × ${viewport.height}`, async ({
        page,
      }) => {
        await page.setViewportSize(viewport);
        // Espaçamento mínimo da lista: 0 no desktop (#775), -0.04em fora dele; o site é -0.05em.
        const minSpacing = viewport.width > 1024 ? -0.001 : -0.041;
        const trabalhos = await rowsOf(page, `${locale}/trabalhos`);
        const branding = await rowsOf(page, `${locale}/branding`);

        const cards = page.locator('.directory > .video-hover-trigger');
        for (const [i, title] of BRANDING_TITLES.entries()) {
          await expect(cards.nth(i).locator('.visually-hidden').first()).toHaveText(title);
        }
        expect(branding.map((r) => r.number)).toEqual(['01.', '02.', '03.']);

        for (const [i, row] of branding.entries()) {
          expectRowLikeTrabalhos(row, trabalhos[i], i + 1, minSpacing);
        }
      });
    }
  }

  test('a 1920 × 1080, "Fylhas do Dragão" com a largura perto da do Figma', async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto('/trabalhos');
    await settlePage(page);
    await expect(page.locator('.directory .visually-hidden').first()).toHaveText(
      'Fylhas do Dragão'
    );
    const width = await firstTitleInkWidth(page);
    expectNear(width, FIGMA_FYLHAS_WIDTH, '"Fylhas do Dragão" contra o Figma', FIGMA_TOLERANCE);
  });
});
