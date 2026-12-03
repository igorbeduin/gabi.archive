import type { Page } from '@playwright/test';
import sharp from 'sharp';
import { settlePage } from './fixtures/settle';
import { expect, test } from './fixtures/test';

/**
 * Listas de Branding e Trabalhos como nas telas `branding` e `selected works` do Figma (#719, que
 * substitui o layout da #354). As medidas estão em px do quadro de 1920 × 1080, em escala pelo
 * `figma-frame` (`u` = a menor das razões da tela com o quadro), estimadas do print do Figma
 * (`apps/web/src/styles/_directory-list.scss`):
 *
 * - texto a 55 da borda esquerda da tela; base do texto do último case a 55 + 21,6 da borda de
 *   baixo (a linha do case termina a 55, e a base fica 21,6 acima dela);
 * - uma linha a cada 96, letra de 58;
 * - nenhuma letra de uma linha sobre a outra: a tinta de cada linha, capturada com as outras
 *   escondidas, termina antes de a tinta da linha seguinte começar (a inicial pixelada inclusa);
 * - no Branding, os títulos e os sufixos alinhados pela direita da coluna do maior título.
 *
 * A base do texto é medida com uma sonda de altura zero na linha do número; o começo e o fim de
 * cada linha, com `Range.getClientRects()` dos textos visíveis (sem o halo nem o texto para
 * leitores de tela).
 */

const LEFT = 55;
const BOTTOM_TO_BASELINE = 55 + 21.6;
const STEP = 96;
const FONT = 58;
/** px da tela: a medida do print é estimativa, e o arredondamento do `calc` soma até ~1 px. */
const TOLERANCE = 3;

type Row = {
  baseline: number;
  inkLeft: number;
  inkRight: number;
  labelRight: number;
  rowHeight: number;
  fontSize: number;
};

async function measureRows(page: Page): Promise<Row[]> {
  return page.locator('.directory > .video-hover-trigger').evaluateAll((triggers) =>
    triggers.map((trigger) => {
      const label = trigger.querySelector('.project-card__label') as HTMLElement;
      const number = label.querySelector('.project-card__number') as HTMLElement;
      const probe = document.createElement('span');
      probe.style.cssText = 'display:inline-block;width:0;height:0';
      number.appendChild(probe);
      const baseline = probe.getBoundingClientRect().bottom;
      probe.remove();

      const walker = document.createTreeWalker(label, NodeFilter.SHOW_TEXT);
      const rects: DOMRect[] = [];
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const parent = node.parentElement;
        if (!parent || parent.closest('.visually-hidden, .halo-title__halo')) {
          continue;
        }
        if (!node.textContent?.trim()) {
          continue;
        }
        const range = document.createRange();
        range.selectNodeContents(node);
        rects.push(...Array.from(range.getClientRects()));
      }
      const labelBox = label.getBoundingClientRect();
      return {
        baseline,
        inkLeft: Math.min(...rects.map((r) => r.left)),
        inkRight: Math.max(...rects.map((r) => r.right)),
        labelRight: labelBox.right,
        rowHeight: trigger.getBoundingClientRect().height,
        fontSize: parseFloat(getComputedStyle(number).fontSize),
      };
    })
  );
}

/**
 * Faixa vertical da tinta (px escuros) de cada linha, com as outras linhas escondidas: o print
 * cobre a linha e um passo acima e abaixo dela, onde a tinta de uma letra alta ou de uma
 * descendente apareceria.
 */
async function inkBands(page: Page, count: number): Promise<{ top: number; bottom: number }[]> {
  const triggers = page.locator('.directory > .video-hover-trigger');
  const bands: { top: number; bottom: number }[] = [];
  for (let i = 0; i < count; i++) {
    const box = await triggers.nth(i).evaluate((el, index) => {
      el.parentElement
        ?.querySelectorAll<HTMLElement>(':scope > .video-hover-trigger')
        .forEach((row, j) => {
          row.style.visibility = j === index ? '' : 'hidden';
        });
      const r = el.getBoundingClientRect();
      return { x: r.left, y: r.top, width: r.width, height: r.height };
    }, i);
    const viewport = page.viewportSize() ?? { width: 0, height: 0 };
    const top = Math.max(0, Math.floor(box.y - box.height));
    const bottom = Math.min(viewport.height, Math.ceil(box.y + 2 * box.height));
    const left = Math.max(0, Math.floor(box.x - 20));
    const right = Math.min(viewport.width, Math.ceil(box.x + box.width + 20));
    const png = await page.screenshot({
      clip: { x: left, y: top, width: right - left, height: bottom - top },
      animations: 'disabled',
    });
    const { data, info } = await sharp(png).greyscale().raw().toBuffer({ resolveWithObject: true });
    const inkRows = Array.from({ length: info.height }, (_, y) =>
      data.subarray(y * info.width, (y + 1) * info.width).some((v) => v < 128)
    );
    const first = inkRows.indexOf(true);
    const last = inkRows.lastIndexOf(true);
    expect(first, `linha ${i + 1} sem tinta`).toBeGreaterThanOrEqual(0);
    // O print vem em px do aparelho (2× no Desktop Safari): de volta para px da página.
    const scale = info.height / (bottom - top);
    bands.push({ top: top + first / scale, bottom: top + (last + 1) / scale });
  }
  await triggers.evaluateAll((rows) => {
    for (const row of rows) {
      (row as HTMLElement).style.visibility = '';
    }
  });
  return bands;
}

function expectNear(actual: number, expected: number, label: string, tolerance = TOLERANCE) {
  expect(
    Math.abs(actual - expected),
    `${label}: ${actual.toFixed(1)} para ${expected.toFixed(1)}`
  ).toBeLessThanOrEqual(tolerance);
}

/** Letra, alvo e passo de cada linha. */
function expectRowsSizeAndStep(rows: Row[], u: number) {
  for (const [i, row] of rows.entries()) {
    expectNear(row.fontSize, FONT * u, `letra da linha ${i + 1}`, 0.5);
    // Área de hover e de clique: a linha inteira, nunca menor que um alvo de toque.
    expect(row.rowHeight, `altura da linha ${i + 1}`).toBeGreaterThanOrEqual(44);
  }
  for (let i = 1; i < rows.length; i++) {
    expectNear(rows[i].baseline - rows[i - 1].baseline, STEP * u, `passo da linha ${i + 1}`, 1);
  }
}

/** Nenhuma tinta de uma linha por cima da linha seguinte. */
function expectNoInkOverlap(bands: { top: number; bottom: number }[]) {
  for (let i = 1; i < bands.length; i++) {
    expect(
      bands[i - 1].bottom,
      `a tinta da linha ${i} (até y ${bands[i - 1].bottom}) passa por cima da linha ${i + 1} (de y ${bands[i].top})`
    ).toBeLessThanOrEqual(bands[i].top);
  }
}

/**
 * Trabalhos: todas as linhas começam na borda esquerda da lista. Branding: os sufixos `.01` em
 * coluna, com as linhas terminando todas na mesma borda direita.
 */
function expectAlignment(rows: Row[], align: 'left' | 'right', u: number) {
  for (const [i, row] of rows.entries()) {
    if (align === 'left') {
      expectNear(row.inkLeft, LEFT * u, `começo da linha ${i + 1}`);
    } else {
      expectNear(row.labelRight, rows[0].labelRight, `fim da linha ${i + 1}`, 1);
    }
  }
}

const VIEWPORTS = [
  { width: 1512, height: 982 },
  { width: 1280, height: 720 },
  { width: 1920, height: 1080 },
];

const PAGES = [
  { path: '/trabalhos', align: 'left' },
  { path: '/en/trabalhos', align: 'left' },
  { path: '/branding', align: 'right' },
  { path: '/en/branding', align: 'right' },
] as const;

test.describe('Listas de Branding e Trabalhos no canto inferior esquerdo, como no Figma (#719)', () => {
  test.beforeEach(({ isMobile }) => {
    test.skip(isMobile, 'o quadro do Figma é o do desktop');
  });

  for (const viewport of VIEWPORTS) {
    for (const { path, align } of PAGES) {
      test(`${path} em ${viewport.width} × ${viewport.height}`, async ({ page }) => {
        await page.setViewportSize(viewport);
        await page.goto(path);
        // Mede com a Archivo Narrow carregada: com a fonte de reserva a caixa do texto muda.
        await settlePage(page);
        const u = Math.min(viewport.width / 1920, viewport.height / 1080);

        const rows = await measureRows(page);
        expect(rows).toHaveLength(3);

        expectRowsSizeAndStep(rows, u);
        expectNoInkOverlap(await inkBands(page, rows.length));

        // Canto inferior esquerdo da tela.
        expectNear(
          rows[rows.length - 1].baseline,
          viewport.height - BOTTOM_TO_BASELINE * u,
          'base do último case'
        );
        expectNear(Math.min(...rows.map((r) => r.inkLeft)), LEFT * u, 'borda esquerda da lista');

        expectAlignment(rows, align, u);
        // A lista é a da esquerda: não chega à metade da tela (o lado do ano da #721).
        expect(Math.max(...rows.map((r) => r.inkRight))).toBeLessThan(viewport.width / 2);
      });
    }
  }
});
