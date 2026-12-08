import { expect, type Page, test } from './fixtures/test';

/**
 * #723 e #777: os textos do case (blocos de texto e ficha técnica, ADR 017) ficam justificados na
 * caixa do Figma (`s2studio`), com a letra, a entrelinha e o espaçamento entre letras do Figma e
 * sem hifenização (o dono escolheu seguir o Figma na #777, mesmo com vãos maiores no celular). A
 * última linha de cada parágrafo, e cada linha da ficha técnica que termina em quebra, continua à
 * esquerda (`text-align-last: auto`).
 *
 * O case do Figma é o S2 Studio, que só existe no R2: o fixture dos E2E não o tem. O teste usa A
 * Leste, que tem um bloco de texto (dois parágrafos) e a ficha técnica (com título), e põe no bloco
 * o texto da S2 Studio que está no Figma, para comparar as quebras de linha com as do Figma.
 */

const VIEWPORTS = [
  { width: 1920, height: 1080 },
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
] as const;

const LOCALES = [
  { prefix: '', lang: 'pt-BR' },
  { prefix: '/en', lang: 'en' },
] as const;

/**
 * O texto da S2 Studio no Figma (`s2studio`, nó 106:68), com as quebras de linha do print a 1920:
 * cada item é uma linha.
 */
const FIGMA_LINES = [
  [
    'O ”s2 studio” é o projeto mais íntimo de todo o meu portfólio. É uma extensão da Gabriela como designer, marca e',
    'artista. Tudo começou com um desejo de criar pra mim mesma, ter um lugar de liberdade criativa para me expressar e',
    'mostrar para as pessoas parte desse universo que venho construindo desde 2025.',
  ],
  [
    'Em 2025, comecei a participar de algumas feiras de design e arte impressa sempre expondo com meu nome pessoal.',
    'Todas essas etapas foram fundamentais para a execução do s2 studio, porque foi quando meu trabalho começou a',
    'atingir um público que se identifica, usa e gosta dos produtos que eu havia começado a produzir. Foi a partir dessa',
    'demanda que, em 2026, estruturei melhor a ideia da marca e realizei um editorial para o lançamento ao lado de uma',
    'equipe maravilhosa.',
  ],
] as const;

/** Medidas do Figma em px do quadro de 1920 (#777): letra, passo entre linhas e coluna. */
const FIGMA = { fontSize: 32, lineHeight: 43, left: 253, width: 1400 } as const;

/**
 * Parágrafos de medida do celular (escritos para o teste, não são textos da Gabi): palavras longas,
 * como as de um texto de case real, que a hifenização quebraria a 390 px.
 */
const SAMPLE = {
  'pt-BR':
    'Durante o desenvolvimento do projeto, participei de exposições independentes e feiras de arte impressa, sempre experimentando composições tipográficas, colagens fotográficas e intervenções manuais. Essas experiências foram fundamentais para consolidar uma linguagem visual própria, reconhecível e coerente com o universo da marca.',
  en: 'Throughout the development of the project, I took part in independent exhibitions and printed art fairs, always experimenting with typographic compositions, photographic collages and handmade interventions. These experiences were fundamental to consolidate a visual language of my own, recognizable and consistent with the universe of the brand.',
} as const;

interface Layout {
  /** Quantas palavras há em cada linha, parágrafo por parágrafo. */
  wordsPerLine: number[][];
  /** Palavras quebradas em duas linhas (hifenizadas). */
  hyphenated: number;
  /** O topo de cada linha, parágrafo por parágrafo, relativo ao topo do primeiro parágrafo. */
  lineTops: number[][];
}

/** Põe `texts` nos parágrafos do primeiro bloco do case e mede as linhas de cada um. */
async function layoutOf(page: Page, texts: readonly string[]): Promise<Layout> {
  const block = page.locator('.showcase-text').first();
  await block.scrollIntoViewIfNeeded();
  await page.evaluate(() => document.fonts.ready);
  return block.evaluate((el, samples) => {
    const paragraphs = [...el.querySelectorAll<HTMLElement>('.showcase-text__paragraph')];
    samples.forEach((sample, index) => {
      paragraphs[index].textContent = sample;
    });
    const origin = paragraphs[0].getBoundingClientRect().top;
    const result = { wordsPerLine: [] as number[][], hyphenated: 0, lineTops: [] as number[][] };
    for (const p of paragraphs.slice(0, samples.length)) {
      const node = p.firstChild as Text;
      const counts = new Map<number, number>();
      for (const match of (node.textContent ?? '').matchAll(/\S+/g)) {
        const range = document.createRange();
        range.setStart(node, match.index);
        range.setEnd(node, match.index + match[0].length);
        const rects = [...range.getClientRects()];
        const top = Math.round(rects[0].top - origin);
        counts.set(top, (counts.get(top) ?? 0) + 1);
        if (new Set(rects.map((rect) => Math.round(rect.top))).size > 1) {
          result.hyphenated += 1;
        }
      }
      result.lineTops.push([...counts.keys()]);
      result.wordsPerLine.push([...counts.values()]);
    }
    return result;
  }, texts);
}

const wordCount = (line: string) => line.split(/\s+/).filter(Boolean).length;

/** Letra, entrelinha, espaçamento e caixa do primeiro parágrafo do case. */
function paragraphMetrics(page: Page) {
  return page
    .locator('.showcase-text__paragraph')
    .first()
    .evaluate((p) => {
      const style = getComputedStyle(p);
      const rect = p.getBoundingClientRect();
      return {
        fontSize: Number.parseFloat(style.fontSize),
        lineHeight: Number.parseFloat(style.lineHeight),
        letterSpacing:
          style.letterSpacing === 'normal' ? 0 : Number.parseFloat(style.letterSpacing),
        left: rect.left,
        width: rect.width,
      };
    });
}

/**
 * As quebras de linha de `FIGMA_LINES`, com no máximo uma palavra de diferença no fim de cada
 * linha, nenhuma palavra hifenizada, o passo `step` entre linhas e uma linha em branco entre os
 * parágrafos.
 */
function expectFigmaBreaks(layout: Layout, step: number) {
  expect(layout.hyphenated).toBe(0);
  FIGMA_LINES.forEach((lines, index) => {
    const expected = lines.map(wordCount);
    const actual = layout.wordsPerLine[index];
    expect(actual, `linhas do parágrafo ${index + 1}`).toHaveLength(expected.length);
    let expectedEnd = 0;
    let actualEnd = 0;
    expected.forEach((count, line) => {
      expectedEnd += count;
      actualEnd += actual[line];
      expect(
        Math.abs(actualEnd - expectedEnd),
        `parágrafo ${index + 1}, linha ${line + 1}`
      ).toBeLessThanOrEqual(1);
    });
  });
  const [first, second] = layout.lineTops;
  for (let line = 1; line < first.length; line += 1) {
    expect(Math.abs(first[line] - first[line - 1] - step)).toBeLessThanOrEqual(1);
  }
  expect(Math.abs(second[0] - first[first.length - 1] - 2 * step)).toBeLessThanOrEqual(1.5);
}

test.describe('Showcase: textos do case justificados como no Figma (#723, #777)', () => {
  for (const viewport of VIEWPORTS) {
    for (const { prefix, lang } of LOCALES) {
      test(`justificado sem hifenização em ${lang}, ${viewport.width}×${viewport.height}`, async ({
        page,
      }) => {
        await page.setViewportSize(viewport);
        await page.goto(`${prefix}/showcase/a-leste`);

        const texts = page.locator('.showcase-text');
        await expect(texts).toHaveCount(2);
        await expect(texts.nth(1).locator('.showcase-text__title')).toBeVisible();
        const styles = await page
          .locator('.showcase-text__title, .showcase-text__paragraph')
          .evaluateAll((list) =>
            list.map((el) => {
              const style = getComputedStyle(el);
              return {
                title: el.classList.contains('showcase-text__title'),
                textAlign: style.textAlign,
                textAlignLast: style.textAlignLast,
                hyphens: style.hyphens,
                // O Safari 16 só hifeniza pelo prefixo (#704); vazio onde o navegador não o tem.
                webkitHyphens: style.getPropertyValue('-webkit-hyphens') || 'manual',
                lang: el.closest('[lang]')?.getAttribute('lang'),
              };
            })
          );
        // Bloco de texto (2 parágrafos) + ficha técnica (título e 1 parágrafo).
        expect(styles).toHaveLength(4);
        expect(styles.filter((style) => style.title)).toHaveLength(1);
        for (const style of styles) {
          expect(style).toEqual({
            title: style.title,
            textAlign: 'justify',
            textAlignLast: 'auto',
            hyphens: 'manual',
            webkitHyphens: 'manual',
            lang,
          });
        }
      });
    }
  }

  test('1920×1080: letra, entrelinha, espaçamento, coluna e ficha técnica do Figma', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto('/showcase/a-leste');

    const metrics = await paragraphMetrics(page);
    expect(metrics.fontSize).toBeCloseTo(FIGMA.fontSize, 0);
    expect(metrics.lineHeight).toBeCloseTo(FIGMA.lineHeight, 0);
    expect(Math.abs(metrics.letterSpacing)).toBeLessThan(0.1);
    expect(Math.abs(metrics.left - FIGMA.left)).toBeLessThanOrEqual(1.5);
    expect(Math.abs(metrics.width - FIGMA.width)).toBeLessThanOrEqual(1.5);

    // Ficha técnica: a mesma letra do texto, com o título colado na primeira linha (passo de 43).
    const credits = await page
      .locator('.showcase-text')
      .nth(1)
      .evaluate((el) => {
        const title = el.querySelector('.showcase-text__title') as HTMLElement;
        const body = el.querySelector('.showcase-text__paragraph') as HTMLElement;
        return {
          step: body.getBoundingClientRect().top - title.getBoundingClientRect().top,
          fontSize: Number.parseFloat(getComputedStyle(body).fontSize),
          // O título em caixa alta também tem o espaçamento normal do Figma (antes, +5%).
          titleLetterSpacing: getComputedStyle(title).letterSpacing,
        };
      });
    expect(credits.fontSize).toBeCloseTo(FIGMA.fontSize, 0);
    expect(credits.titleLetterSpacing).toBe('normal');
    expect(Math.abs(credits.step - FIGMA.lineHeight)).toBeLessThanOrEqual(1);
  });

  test('1920×1080: as mesmas quebras de linha do Figma, sem hífen', async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto('/showcase/a-leste');
    expectFigmaBreaks(
      await layoutOf(
        page,
        FIGMA_LINES.map((lines) => lines.join(' '))
      ),
      FIGMA.lineHeight
    );
  });

  // Com a barra de rolagem clássica (Chrome de Linux e Windows), a coluna do case perde a largura
  // da barra. O headless a esconde: o teste estreita a coluna à mão e confere que a letra encolhe
  // na mesma proporção da caixa do texto, e as quebras do Figma ficam (`cqw`, não `vw`).
  test('1920×1080 com a coluna 17 px mais estreita (barra de rolagem): a letra acompanha', async ({
    page,
  }) => {
    const SCROLLBAR = 17;
    const scale = (1920 - SCROLLBAR) / 1920;
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto('/showcase/a-leste');
    await page.locator('.showcase-layout__items').evaluate((el, bar) => {
      el.style.width = `calc(100% - ${bar}px)`;
    }, SCROLLBAR);

    const metrics = await paragraphMetrics(page);
    expect(Math.abs(metrics.width - FIGMA.width * scale)).toBeLessThanOrEqual(1.5);
    expect(Math.abs(metrics.fontSize - FIGMA.fontSize * scale)).toBeLessThanOrEqual(0.1);
    expect(Math.abs(metrics.lineHeight - FIGMA.lineHeight * scale)).toBeLessThanOrEqual(0.5);
    expectFigmaBreaks(
      await layoutOf(
        page,
        FIGMA_LINES.map((lines) => lines.join(' '))
      ),
      FIGMA.lineHeight * scale
    );
  });

  for (const { prefix, lang } of LOCALES) {
    test(`nenhuma palavra hifenizada no celular em ${lang} (390×844)`, async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(`${prefix}/showcase/a-leste`);
      const layout = await layoutOf(page, [SAMPLE[lang], FIGMA_LINES[1].join(' ')]);
      // Linhas de verdade (não um parágrafo de uma linha só), e nenhuma palavra partida entre elas.
      expect(layout.wordsPerLine[0].length).toBeGreaterThan(3);
      expect(layout.hyphenated).toBe(0);
    });
  }
});
