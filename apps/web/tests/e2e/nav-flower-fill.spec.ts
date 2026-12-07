import { flowerImage, flowerShare } from './fixtures/flower';
import { armPageLoad } from './fixtures/settle';
import { expect, type Page, test } from './fixtures/test';

/**
 * #708 — em todas as páginas a flor do menu é preenchida, sem borda e com a letra preta, na cor do
 * menu da página (a do halo do `NavDrawer`, #628): branca (`#f2f2f2`) no rosa do About, rosa
 * (`#ffc6f7`) nas outras, inclusive no preto do Contato e no quase-preto da 404. Antes, About, 404 e
 * Contato tinham a flor só de contorno (#355, #627), desenhada por um filtro SVG sobre a imagem rosa.
 *
 * #748 — a imagem é uma só, a flor branca (`flor-menu-tinta-*`), e a cor vem de um filtro por cor
 * (`nav-flower-tint-pink`, na cor do About do `site.json`, e `nav-flower-tint-white`). A cor do
 * preenchimento se mede na tela; o `site-colors.spec.ts` troca a cor do About.
 */

const PINK = { filter: 'url("#nav-flower-tint-pink")', hex: '#ffc6f7' };
const WHITE = { filter: 'url("#nav-flower-tint-white")', hex: '#f2f2f2' };
const FILE = /\/images\/flor-menu-tinta-(120|240)\.webp$/;

const ROUTES = [
  { path: '/', flower: PINK },
  { path: '/archive', flower: PINK },
  { path: '/showcase/leticia-piercer', flower: PINK },
  { path: '/colagens', flower: PINK },
  { path: '/branding', flower: PINK },
  { path: '/trabalhos', flower: PINK },
  { path: '/about', flower: WHITE },
  { path: '/contato', flower: PINK },
  { path: '/rota-que-nao-existe', flower: PINK },
  { path: '/en/about', flower: WHITE },
  { path: '/en/contato', flower: PINK },
];

/** A flor branca com o filtro da cor e, quando visível, o preenchimento nessa cor na tela. */
async function expectFlower(page: Page, flower: typeof PINK, where: string, visible = true) {
  await expect
    .poll(async () => (await flowerImage(page)).filter, { message: where })
    .toBe(flower.filter);
  expect((await flowerImage(page)).src, where).toMatch(FILE);
  if (visible) {
    // O preenchimento cobre perto de metade da caixa; o fundo e as letras ficam de fora.
    expect(await flowerShare(page, flower.hex), `${where}: preenchimento`).toBeGreaterThan(0.25);
  }
}

test.describe('flor do menu preenchida na cor do menu da página (#708, #748)', () => {
  for (const { path, flower } of ROUTES) {
    test(`em ${path}, a flor é a ${flower === WHITE ? 'branca' : 'rosa'} preenchida`, async ({
      page,
    }) => {
      await page.goto(path);
      // Na Home a flor fica escondida (M6-05): confere o arquivo e o filtro, sem a captura.
      await expectFlower(page, flower, path, path !== '/');
      await expect(page.locator('svg filter[id^="nav-flower-outline"]')).toHaveCount(0);
    });
  }

  // O NavMenu é `transition:persist`: a flor da primeira carga fica, e a cor tem de trocar na rota,
  // também no voltar do navegador. Desde a #748 a troca é só do filtro, sem baixar outra imagem.
  test('troca de cor na navegação: About, Contato, Archive, About e voltar ao Archive', async ({
    page,
  }) => {
    await page.goto('/about');
    await expectFlower(page, WHITE, '/about');
    const first = (await flowerImage(page)).src;

    for (const [href, flower] of [
      ['/contato', PINK],
      ['/archive', PINK],
      ['/about', WHITE],
    ] as const) {
      // O `astro:page-load` da rota nova fecha o menu: a volta seguinte clica depois dele (#750).
      const pageLoad = await armPageLoad(page);
      await page.locator('#nav-trigger').click();
      await page.locator(`.nav-drawer__link[href="${href}"]`).click();
      await expect(page).toHaveURL(new RegExp(`${href}$`));
      await pageLoad();
      await expectFlower(page, flower, `${href} (navegação)`);
      expect((await flowerImage(page)).src).toBe(first);
    }

    await page.goBack();
    await expect(page).toHaveURL(/\/archive$/);
    await expectFlower(page, PINK, '/archive (voltar)');
  });
});
