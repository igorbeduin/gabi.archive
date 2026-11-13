import { expect, test } from './fixtures/test';

/**
 * Fonte do site como no Figma (#351): Archivo Narrow auto-hospedada, com -5% de espaçamento entre
 * letras, no corpo e nos títulos; a PF Pixel Script fica nas iniciais.
 */

const pages = ['/', '/about', '/contato', '/branding'];

for (const path of pages) {
  test(`${path} carrega a Archivo Narrow do próprio site e não pede a Aptos`, async ({ page }) => {
    const fontRequests: string[] = [];
    page.on('request', (request) => {
      if (request.resourceType() === 'font') {
        fontRequests.push(new URL(request.url()).pathname);
      }
    });
    await page.goto(path);
    await page.evaluate(() => document.fonts.ready);

    const loaded = await page.evaluate(() => document.fonts.check('400 16px "Archivo Narrow"'));
    expect(loaded).toBe(true);
    expect(fontRequests).toContain('/fonts/archivo-narrow-latin-wght-normal.woff2');
    expect(fontRequests.filter((url) => /aptos/i.test(url))).toEqual([]);
  });
}

// `em` em letter-spacing vira px no elemento que o declara e os filhos herdam o px: o -5% tem de
// valer contra o tamanho de cada texto, inclusive nos que herdam o tamanho de um bloco (as linhas
// do manifesto, as listas de 24 px, o rodapé) e nos spans do título de 48 px.
const aboutTexts = [
  '.about-panel__manifesto .about-panel__block > span',
  '.about-panel__list li',
  '.about-panel__job-title',
  '.about-panel__footer span',
  '.dynamic-title__display',
];

test('textos do Sobre mim em Archivo Narrow com -0,05em do próprio tamanho; inicial em PF Pixel Script', async ({
  page,
}) => {
  await page.goto('/about');
  await page.evaluate(() => document.fonts.ready);

  const style = (selector: string) =>
    page
      .locator(selector)
      .first()
      .evaluate((el) => {
        const css = getComputedStyle(el);
        return {
          family: css.fontFamily,
          spacing: Number.parseFloat(css.letterSpacing),
          size: Number.parseFloat(css.fontSize),
        };
      });

  for (const selector of aboutTexts) {
    const { family, spacing, size } = await style(selector);
    expect(family.startsWith('"Archivo Narrow"'), `${selector}: ${family}`).toBe(true);
    expect(spacing, `${selector}: letter-spacing com font-size ${size}`).toBeCloseTo(
      -0.05 * size,
      1
    );
  }

  const pixel = await style('.dynamic-title__pixel');
  expect(pixel.family.startsWith('"PF Pixel Script"')).toBe(true);
  expect(pixel.spacing, 'inicial: letter-spacing').toBeCloseTo(-0.05 * pixel.size, 1);
});
