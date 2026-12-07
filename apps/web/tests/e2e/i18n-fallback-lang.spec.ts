import { expect, type Page, test } from './fixtures/test';

/**
 * #758: na página EN, o texto do banco sem tradução mostra o PT (ADR 013) e sai com
 * `lang="pt-BR"`, para a hifenização (#723) e o leitor de tela seguirem o português (WCAG 3.1.2).
 * O texto traduzido sai sem `lang` próprio e segue o `<html lang="en">`.
 *
 * Fixture do banco (`packages/catalog/db/`): o bloco de texto de Fylhas do Dragão só tem PT; os
 * dois blocos de A Leste (texto e ficha técnica) têm PT e EN; o `site.json` é todo no formato antigo
 * (só PT); no Acervo, os títulos são só PT, `aleste-cartazinbloom` tem a descrição em PT e EN e
 * `aleste-cartazinbloom2-2026`, só em PT.
 */

/** O `lang` de cada elemento, `null` sem o atributo. */
const langs = (page: Page, selector: string) =>
  page.locator(selector).evaluateAll((list) => list.map((el) => el.getAttribute('lang')));

test.describe('Texto que cai no PT na página EN (#758)', () => {
  test('bloco de texto do case sem tradução: lang="pt-BR", com a hifenização ligada', async ({
    page,
  }) => {
    await page.goto('/en/showcase/fylhas-do-dragao');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    const paragraphs = page.locator('.showcase-text__paragraph');
    await expect(paragraphs).toHaveCount(24);
    expect(new Set(await langs(page, '.showcase-text__paragraph'))).toEqual(new Set(['pt-BR']));
    await expect(paragraphs.first()).toHaveCSS('hyphens', 'auto');
    // O título do case (só PT no fixture) também.
    await expect(page.locator('.showcase-layout h1')).toHaveAttribute('lang', 'pt-BR');
  });

  test('bloco traduzido e ficha técnica traduzida: nenhum lang próprio', async ({ page }) => {
    await page.goto('/en/showcase/a-leste');
    await expect(page.locator('.showcase-text__paragraph').first()).toHaveText(
      'Sample case text (fixture for #348).'
    );
    await expect(page.locator('.showcase-text')).toHaveCount(2);
    await expect(page.locator('.showcase-text [lang], .showcase-text[lang]')).toHaveCount(0);
  });

  test('na página PT, nada ganha lang próprio', async ({ page }) => {
    await page.goto('/showcase/fylhas-do-dragao');
    await expect(page.locator('html')).toHaveAttribute('lang', 'pt-BR');
    await expect(page.locator('.showcase-layout [lang]')).toHaveCount(0);
  });

  test('/about com o site.json só em PT: manifesto, listas e rodapé com lang="pt-BR"', async ({
    page,
  }) => {
    await page.goto('/en/about');
    const blocks = await langs(page, '.about-panel__block');
    expect(blocks.length).toBeGreaterThan(0);
    expect(new Set(blocks)).toEqual(new Set(['pt-BR']));
    expect(new Set(await langs(page, '.about-panel__list li'))).toEqual(new Set(['pt-BR']));
    expect(new Set(await langs(page, '.about-panel__footer span'))).toEqual(new Set(['pt-BR']));
  });

  test('Acervo: título e descrição da peça seguem o próprio idioma, no Lightbox também', async ({
    page,
  }) => {
    await page.goto('/en/archive');
    const UNTRANSLATED =
      '[data-archive-set] [data-archive-src$="/archive/aleste-cartazinbloom2-2026"]';
    const TRANSLATED = '[data-archive-set] [data-archive-src$="/archive/aleste-cartazinbloom"]';
    await expect(page.locator(`${TRANSLATED} .archive-item__title`)).toHaveAttribute(
      'lang',
      'pt-BR'
    );

    const dialog = page.locator('[data-archive-lightbox]');
    const title = dialog.locator('[data-archive-lightbox-title]');
    const description = dialog.locator('[data-archive-lightbox-description]');
    const open = async (selector: string) => {
      await page.locator(selector).focus();
      await page.keyboard.press('Enter');
      await expect(dialog).toHaveJSProperty('open', true);
    };

    // Descrição só em PT primeiro: a peça seguinte não pode herdar o `lang` dela.
    await open(UNTRANSLATED);
    await expect(title).toHaveAttribute('lang', 'pt-BR');
    await expect(description).toHaveAttribute('lang', 'pt-BR');
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveJSProperty('open', false);

    await open(TRANSLATED);
    await expect(description).toHaveText(/^Poster for the In Bloom exhibition\./);
    await expect(description).not.toHaveAttribute('lang', /.*/);
    await expect(title).toHaveAttribute('lang', 'pt-BR');
  });
});
