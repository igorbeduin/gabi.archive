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

// O `:where(body *)` devolve o -5% a cada elemento (#351), então um espaçamento próprio só vale no
// elemento que o declara (#456): se o texto está num filho, o filho volta ao -5% sem aviso. Aqui,
// dentro de todo bloco com espaçamento próprio, nenhum texto pode estar no -5%. Os campos de
// formulário (ferramentas de edição e Debug) ficam com o `normal` do navegador.
const spacingPages = [
  '/',
  '/about',
  '/colagens',
  '/branding',
  '/showcase/leticia-piercer',
  '/rota-que-nao-existe',
];

for (const path of spacingPages) {
  test(`${path}: espaçamento próprio chega ao texto e campos ficam com o normal`, async ({
    page,
  }) => {
    await page.goto(path);
    const result = await page.evaluate(() => {
      const describe = (el: Element) => [el.tagName.toLowerCase(), ...el.classList].join('.');
      // Espaçamento em fração do próprio tamanho; `null` para `normal`.
      const ratio = (el: Element) => {
        const css = getComputedStyle(el);
        const spacing = Number.parseFloat(css.letterSpacing);
        const size = Number.parseFloat(css.fontSize);
        return Number.isNaN(spacing) || !size ? null : spacing / size;
      };
      const isBody = (value: number | null) => value !== null && Math.abs(value + 0.05) < 0.005;
      const hasOwnText = (el: Element) =>
        [...el.childNodes].some((node) => node.nodeType === 3 && node.textContent?.trim());

      const lost: string[] = [];
      for (const block of document.querySelectorAll('body *')) {
        const own = ratio(block);
        if (own === null || isBody(own)) {
          continue;
        }
        for (const child of block.querySelectorAll('*')) {
          if (hasOwnText(child) && isBody(ratio(child))) {
            lost.push(`${describe(block)} (${own.toFixed(3)}em) > ${describe(child)}`);
          }
        }
      }
      const fields = [...document.querySelectorAll('input, textarea, select')]
        .filter((el) => getComputedStyle(el).letterSpacing !== 'normal')
        .map(describe);
      return { lost, fields };
    });
    expect(result.lost, 'texto no -5% dentro de bloco com espaçamento próprio').toEqual([]);
    expect(result.fields, 'campo de formulário sem o letter-spacing normal').toEqual([]);
  });
}

test('a Home tem campos (HUD do Debug) e eles ficam com o letter-spacing normal', async ({
  page,
}) => {
  await page.goto('/');
  const fields = page.locator('input, textarea, select');
  expect(await fields.count()).toBeGreaterThan(0);
  expect(
    await fields.first().evaluate((el) => getComputedStyle(el).letterSpacing),
    'campo da Home'
  ).toBe('normal');
});
