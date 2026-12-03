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
 * - no Branding, os títulos e os sufixos alinhados pela direita da coluna do maior título;
 * - ano do case à direita (#721): base na do título, borda direita a 55 da borda direita da tela,
 *   letra de 64; sem ano no banco, nada no lugar;
 * - linha sólida entre os cases (#721): na cor do texto, de 1,8 (no mínimo 1 px), 21,6 abaixo da
 *   base do texto (o fim da linha da grade), de uma margem de 55 à outra; nenhuma depois do último.
 *
 * A base do texto é medida com uma sonda de altura zero na linha do número; o começo e o fim de
 * cada linha, com `Range.getClientRects()` dos textos visíveis (sem o halo nem o texto para
 * leitores de tela).
 */

const LEFT = 55;
const BOTTOM_TO_BASELINE = 55 + 21.6;
const STEP = 96;
const FONT = 58;
const YEAR_FONT = 64;
const RULE = 1.8;
const BASELINE_TO_RULE = 21.6;
/** Títulos do fixture, na ordem das listas (o nome acessível do link é o título e o ano). */
const TITLES: Record<string, string[]> = {
  trabalhos: ['Fylhas do Dragão', 'A Leste', 'Djs Gostosas'],
  branding: ['Langart', 'Leticila Piercer', 'Catarine Camargo'],
};
/** Anos do fixture (`packages/catalog/db/*.manifest.json`), os do Figma; sem ano: `null`. */
const YEARS: Record<string, (string | null)[]> = {
  trabalhos: ['2026', '2026', '2026'],
  branding: ['2025', '2025', null],
};
/** px da tela: a medida do print é estimativa, e o arredondamento do `calc` soma até ~1 px. */
const TOLERANCE = 3;

type Row = {
  year: string | null;
  yearRight: number | null;
  yearBaseline: number | null;
  yearFontSize: number | null;
  rowLeft: number;
  rowTop: number;
  rowRight: number;
  rowBottom: number;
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
      /** Base do texto de `el`: uma sonda de altura zero na linha dele. */
      const baselineOf = (el: HTMLElement) => {
        const probe = document.createElement('span');
        probe.style.cssText = 'display:inline-block;width:0;height:0';
        el.appendChild(probe);
        const bottom = probe.getBoundingClientRect().bottom;
        probe.remove();
        return bottom;
      };
      /** Ano (#721): texto, borda direita do texto, base e letra; `null` sem ano. */
      const yearOf = (year: HTMLElement | null) => {
        if (!year) {
          return { year: null, yearRight: null, yearBaseline: null, yearFontSize: null };
        }
        const range = document.createRange();
        range.selectNodeContents(year);
        return {
          year: year.textContent?.trim() ?? null,
          yearRight: range.getBoundingClientRect().right,
          yearBaseline: baselineOf(year),
          yearFontSize: parseFloat(getComputedStyle(year).fontSize),
        };
      };
      const label = trigger.querySelector('.project-card__label') as HTMLElement;
      const number = label.querySelector('.project-card__number') as HTMLElement;
      const baseline = baselineOf(number);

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
      const box = trigger.getBoundingClientRect();
      return {
        ...yearOf(trigger.querySelector<HTMLElement>('.project-card__year')),
        rowLeft: box.left,
        rowTop: box.top,
        rowRight: box.right,
        rowBottom: box.bottom,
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
  // Só a tinta do texto: a linha fina entre os cases (#721) tem o próprio teste.
  const hideRules = await page.addStyleTag({
    content: '.directory > .video-hover-trigger::before { visibility: hidden !important; }',
  });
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
  await hideRules.evaluate((el) => (el as Element).remove());
  return bands;
}

/**
 * As linhas finas entre os cases (#721), medidas nos pixels da tela, com os textos escondidos:
 * numa faixa vertical de 1 px no meio da tela, cada sequência de px escuros é uma linha. Devolve o
 * centro e a espessura de cada uma, em px da página, e, na altura de cada uma, os pontos da
 * faixa horizontal da margem esquerda à direita que não são escuros (linha pontilhada ou
 * tracejada teria vãos).
 */
async function measureRules(
  page: Page,
  area: { top: number; bottom: number },
  margin: number
): Promise<Rule[]> {
  const viewport = page.viewportSize() ?? { width: 0, height: 0 };
  const top = Math.max(0, Math.floor(area.top));
  const bottom = Math.min(viewport.height, Math.ceil(area.bottom));
  const hideText = await page.addStyleTag({
    content:
      '.directory .project-card__label, .directory .project-card__year { visibility: hidden !important; }',
  });
  const png = await page.screenshot({
    clip: { x: 0, y: top, width: viewport.width, height: bottom - top },
    animations: 'disabled',
  });
  await hideText.evaluate((el) => (el as Element).remove());
  const { data, info } = await sharp(png).greyscale().raw().toBuffer({ resolveWithObject: true });
  const scale = info.width / viewport.width;
  const dark = (x: number, y: number) => data[y * info.width + x] < 128;
  const midX = Math.round((viewport.width / 2) * scale);
  const runs: { start: number; end: number }[] = [];
  for (let y = 0; y < info.height; y++) {
    if (!dark(midX, y)) {
      continue;
    }
    const last = runs[runs.length - 1];
    if (last && last.end === y) {
      last.end = y + 1;
    } else {
      runs.push({ start: y, end: y + 1 });
    }
  }
  const left = Math.ceil(margin * scale) + 1;
  const right = Math.floor((viewport.width - margin) * scale) - 1;
  return runs.map(({ start, end }) => {
    const y = Math.floor((start + end - 1) / 2);
    let gaps = 0;
    for (let x = left; x <= right; x++) {
      gaps += dark(x, y) ? 0 : 1;
    }
    let outside = 0;
    for (let x = 0; x < info.width; x++) {
      if (x < left - 3 * scale || x > right + 3 * scale) {
        outside += dark(x, y) ? 1 : 0;
      }
    }
    return {
      center: top + (start + end) / 2 / scale,
      thickness: (end - start) / scale,
      gaps,
      outside,
    };
  });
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

type Rule = { center: number; thickness: number; gaps: number; outside: number };

/**
 * Ano de cada linha (#721): o do fixture, com a borda direita na margem da tela e a base na do
 * título; sem ano, nada no lugar. A linha (o link) vai de uma margem à outra, com ou sem ano.
 */
function expectYears(
  rows: Row[],
  listing: string,
  layout: { left: number; right: number; yearFont: (row: Row) => number }
) {
  expect(rows.map((r) => r.year)).toEqual(YEARS[listing]);
  for (const [i, row] of rows.entries()) {
    expectNear(row.rowLeft, layout.left, `começo da linha ${i + 1}`, 1);
    expectNear(row.rowRight, layout.right, `fim da linha ${i + 1}`, 1);
    if (row.year === null) {
      continue;
    }
    expectNear(row.yearRight ?? 0, layout.right, `borda direita do ano ${i + 1}`);
    expectNear(row.yearBaseline ?? 0, row.baseline, `base do ano ${i + 1}`, 1);
    expect(row.yearRight ?? 0, `ano ${i + 1} depois do título`).toBeGreaterThan(row.inkRight);
    expectNear(row.yearFontSize ?? 0, layout.yearFont(row), `letra do ano ${i + 1}`, 0.5);
  }
}

/** Uma linha sólida entre cada par de cases, em `centers`, de uma margem à outra. */
function expectSolidRules(rules: Rule[], centers: number[], thickness: number) {
  expect(rules, 'uma linha entre cada par de cases').toHaveLength(centers.length);
  for (const [i, rule] of rules.entries()) {
    expectNear(rule.center, centers[i], `linha ${i + 1}`, 2);
    expectNear(rule.thickness, thickness, `espessura da linha ${i + 1}`, 1);
    expect(rule.gaps, `vãos na linha ${i + 1} (não é sólida)`).toBe(0);
    expect(rule.outside, `linha ${i + 1} passa das margens`).toBe(0);
  }
}

/** O ano inteiro dentro da tela e da margem (#721): a lista corta o que passa (`overflow-x`). */
function expectYearsOnScreen(rows: Row[], right: number) {
  for (const [i, row] of rows.entries()) {
    if (row.year !== null) {
      expect(row.yearRight ?? 0, `ano ${i + 1} dentro da tela`).toBeLessThanOrEqual(right + 0.5);
    }
  }
}

/**
 * Branding: os títulos terminam todos na mesma borda direita; Trabalhos: começam todos na mesma
 * borda esquerda.
 */
function expectTitleColumn(rows: Row[], listing: string) {
  for (const [i, row] of rows.entries()) {
    if (listing === 'branding') {
      expectNear(row.inkRight, rows[0].inkRight, `fim do título ${i + 1}`, 1);
    } else {
      expectNear(row.inkLeft, rows[0].inkLeft, `começo do título ${i + 1}`, 1);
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
        // Os títulos ficam na metade esquerda; a direita é a do ano (#721).
        expect(Math.max(...rows.map((r) => r.inkRight))).toBeLessThan(viewport.width / 2);

        // Ano (#721): o do banco, à direita, na base do título; sem ano, nada no lugar.
        const listing = path.endsWith('trabalhos') ? 'trabalhos' : 'branding';
        expectYears(rows, listing, {
          left: LEFT * u,
          right: viewport.width - LEFT * u,
          yearFont: () => YEAR_FONT * u,
        });
        const trigger = page.locator('.directory > .video-hover-trigger');
        // Nome acessível do link: o título e o ano, cada um uma vez.
        for (const [i, title] of TITLES[listing].entries()) {
          const year = YEARS[listing][i];
          await expect(trigger.nth(i)).toHaveAccessibleName(year ? `${title} ${year}` : title);
        }

        // Linha sólida entre os cases (#721), 21,6 abaixo da base de cada um menos o último.
        const rules = await measureRules(
          page,
          { top: rows[0].rowBottom - STEP * u, bottom: rows[rows.length - 1].rowBottom + 4 },
          LEFT * u
        );
        expectSolidRules(
          rules,
          rows.slice(0, -1).map((row) => row.baseline + BASELINE_TO_RULE * u),
          Math.max(1, RULE * u)
        );
        const ruleStyle = await trigger
          .first()
          .evaluate((el) => getComputedStyle(el, '::before').backgroundColor);
        expect(ruleStyle, 'linha na cor do texto').toBe('rgb(26, 26, 26)');
      });
    }
  }
});

/**
 * Celular e tablet (#721, sem tela no Figma): a mesma linha do desktop, com o ano à direita na
 * margem da tela, metade da letra do título fora do desktop, e a linha sólida no meio do vão entre os
 * cases; nada passa da largura da tela.
 */
test.describe('Ano e linha entre os cases no celular e no tablet (#721)', () => {
  test.beforeEach(({ isMobile }) => {
    test.skip(isMobile, 'a largura é a do setViewportSize');
  });

  for (const viewport of [
    { width: 390, height: 844 },
    { width: 768, height: 1024 },
    // Tablet acima de `$bp-tablet` (letra `$text-hero`): 780 px (onde o ano com 64/58 da letra
    // era cortado), iPad em retrato e o limite do desktop.
    { width: 780, height: 1024 },
    { width: 800, height: 1280 },
    { width: 820, height: 1180 },
    { width: 1024, height: 768 },
  ]) {
    for (const { path } of PAGES) {
      test(`${path} em ${viewport.width} × ${viewport.height}`, async ({ page }) => {
        await page.setViewportSize(viewport);
        await page.goto(path);
        await settlePage(page);
        // `$gutter`: clamp(16px, 2vw, 32px).
        const gutter = Math.min(32, Math.max(16, viewport.width * 0.02));
        const rows = await measureRows(page);
        const listing = path.endsWith('trabalhos') ? 'trabalhos' : 'branding';
        const overflow = await page
          .locator('.directory')
          .evaluate((el) => el.scrollWidth - el.clientWidth);
        expect(overflow, 'a lista não passa da largura da tela').toBeLessThanOrEqual(0);
        expectYearsOnScreen(rows, viewport.width - gutter);
        // Fora do desktop, o ano com metade da letra do título.
        expectYears(rows, listing, {
          left: gutter,
          right: viewport.width - gutter,
          yearFont: (row) => row.fontSize / 2,
        });
        expectTitleColumn(rows, listing);

        // Linha no meio do vão entre o fim de uma linha e o começo da seguinte.
        const rules = await measureRules(
          page,
          { top: rows[0].rowBottom - 4, bottom: rows[rows.length - 1].rowBottom + 4 },
          gutter
        );
        expectSolidRules(
          rules,
          rows.slice(1).map((row, i) => (rows[i].rowBottom + row.rowTop) / 2),
          1
        );
      });
    }
  }
});
