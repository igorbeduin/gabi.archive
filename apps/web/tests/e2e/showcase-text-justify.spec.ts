import { expect, type Page, test } from './fixtures/test';

/**
 * #723: os textos do case (blocos de texto e ficha técnica, ADR 017) ficam justificados na caixa do
 * Figma, com hifenização pelo `<html lang>` (pt-BR na página PT, en na EN), para o justificado não
 * abrir rios de espaço no celular. A última linha de cada parágrafo, e cada linha da ficha técnica
 * que termina em quebra, continua à esquerda (`text-align-last: auto`).
 *
 * O fixture de A Leste tem um bloco de texto (dois parágrafos) e a ficha técnica (com título).
 */

const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
] as const;

const LOCALES = [
  { prefix: '', lang: 'pt-BR' },
  { prefix: '/en', lang: 'en' },
] as const;

/**
 * Parágrafos de medida dos rios (escritos para o teste, não são textos da Gabi): os do fixture são
 * curtos demais para encher linhas a 390 px. Palavras longas, como as de um texto de case real.
 */
const SAMPLE = {
  'pt-BR':
    'Durante o desenvolvimento do projeto, participei de exposições independentes e feiras de arte impressa, sempre experimentando composições tipográficas, colagens fotográficas e intervenções manuais. Essas experiências foram fundamentais para consolidar uma linguagem visual própria, reconhecível e coerente com o universo da marca.',
  en: 'Throughout the development of the project, I took part in independent exhibitions and printed art fairs, always experimenting with typographic compositions, photographic collages and handmade interventions. These experiences were fundamental to consolidate a visual language of my own, recognizable and consistent with the universe of the brand.',
} as const;

interface WordGaps {
  /** O maior vão entre duas palavras da mesma linha, em larguras de um espaço normal da fonte. */
  widest: number;
  /** Palavras quebradas em duas linhas (hifenizadas). */
  hyphenated: number;
}

/**
 * Põe `text` no primeiro parágrafo do case e mede os vãos duas vezes, na mesma página: com
 * `hyphens: manual` no estilo inline (sem hifenização automática) e com o estilo real.
 */
async function wordGaps(page: Page, text: string): Promise<{ manual: WordGaps; real: WordGaps }> {
  const paragraph = page.locator('.showcase-text__paragraph').first();
  await paragraph.scrollIntoViewIfNeeded();
  await page.evaluate(() => document.fonts.ready);
  return paragraph.evaluate((p, sample) => {
    p.textContent = sample;
    const node = p.firstChild as Text;
    // O espaço medido fora do fluxo justificado: o canvas com a fonte computada do parágrafo.
    const style = getComputedStyle(p);
    const context = document.createElement('canvas').getContext('2d') as CanvasRenderingContext2D;
    context.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    const space = context.measureText(' ').width;
    const measure = (): WordGaps => {
      const words = [...sample.matchAll(/\S+/g)].map((match) => {
        const range = document.createRange();
        range.setStart(node, match.index);
        range.setEnd(node, match.index + match[0].length);
        const rects = [...range.getClientRects()];
        return {
          top: Math.round(rects[0].top),
          lines: new Set(rects.map((rect) => Math.round(rect.top))).size,
          left: rects[0].left,
          right: rects[rects.length - 1].right,
        };
      });
      let widest = 0;
      for (let i = 1; i < words.length; i += 1) {
        if (words[i].top === words[i - 1].top) {
          widest = Math.max(widest, (words[i].left - words[i - 1].right) / space);
        }
      }
      return { widest, hyphenated: words.filter((word) => word.lines > 1).length };
    };
    p.style.setProperty('-webkit-hyphens', 'manual');
    p.style.hyphens = 'manual';
    const manual = measure();
    p.style.removeProperty('-webkit-hyphens');
    p.style.removeProperty('hyphens');
    return { manual, real: measure() };
  }, text);
}

test.describe('Showcase: textos do case justificados (#723)', () => {
  for (const viewport of VIEWPORTS) {
    for (const { prefix, lang } of LOCALES) {
      test(`justificado com hifenização em ${lang}, ${viewport.width}×${viewport.height}`, async ({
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
                lang: el.closest('[lang]')?.getAttribute('lang'),
              };
            })
          );
        // Bloco de texto (2 parágrafos) + ficha técnica (título e 1 parágrafo).
        expect(styles).toHaveLength(4);
        expect(styles.filter((style) => style.title)).toHaveLength(1);
        for (const style of styles) {
          // O título, em caixa alta, não hifeniza.
          expect(style).toEqual({
            title: style.title,
            textAlign: 'justify',
            textAlignLast: 'auto',
            hyphens: style.title ? 'manual' : 'auto',
            lang,
          });
        }
      });
    }
  }

  for (const { prefix, lang } of LOCALES) {
    test(`sem rios de espaço no celular em ${lang} (390×844)`, async ({ page, browserName }) => {
      test.skip(
        browserName === 'webkit' && process.platform === 'linux',
        'O WebKit de Linux do Playwright não tem dicionário de hifenização: não há o que comparar.'
      );
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(`${prefix}/showcase/a-leste`);
      // No mesmo navegador e na mesma página: a hifenização quebra ao menos uma palavra e deixa o
      // maior vão entre palavras menor que o do justificado sem ela (Chromium, 07/12/2026: ~2 contra
      // ~3,1 espaços em PT e ~2,2 contra ~3,7 em EN).
      const { manual, real } = await wordGaps(page, SAMPLE[lang]);
      expect(manual.hyphenated).toBe(0);
      expect(real.hyphenated).toBeGreaterThan(0);
      expect(real.widest).toBeLessThan(manual.widest);
    });
  }
});
