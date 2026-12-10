import { expectMusicState, MUSIC_SHOWN, mockMusic } from './fixtures/corner';
import { settlePage } from './fixtures/settle';
import { expect, type Page, test } from './fixtures/test';

/**
 * Controles do canto em rosa no Contato (#800, pedido do dono no walkthrough de 09/12/2026). No
 * preto do Contato (`body[data-bg-color='black']`, #627), o "voltar", a casinha, o globo do idioma
 * e a música usam a mesma cor dos links da página (`.contato-card__link`), e não o branco do texto
 * do `body.bg-black`. Nas outras páginas, inclusive na 404 (`bg-dark`), o canto continua na cor do
 * texto da página. A fileira do canto é persistida (`transition:persist`): a cor segue a rota
 * também quando a navegação é pelas View Transitions.
 */

/** Os controles do canto (o idioma e a música pelo link e pelo botão, que pintam o desenho). */
const controls = (page: Page) => ({
  VOLTAR: page.locator('#return-button'),
  CASINHA: page.locator('#home-button'),
  IDIOMA: page.locator('[data-locale-switch] [data-locale-option]'),
  MÚSICA: page.locator('[data-music-toggle]'),
});

/** Cada controle pinta o desenho na `color`. */
async function expectControlsColor(page: Page, color: string) {
  for (const [name, locator] of Object.entries(controls(page))) {
    await expect(locator, `${name}: cor`).toHaveCSS('color', color);
  }
}

/** A cor de repouso dos links da página do Contato. */
const contatoLinkColor = (page: Page) =>
  page
    .locator('.contato-card__link')
    .first()
    .evaluate((el) => getComputedStyle(el).color);

/** A cor do texto da página (a do `body`). */
const bodyColor = (page: Page) => page.locator('body').evaluate((el) => getComputedStyle(el).color);

async function open(page: Page, path: string) {
  await mockMusic(page, 'paused');
  await page.goto(path);
  await settlePage(page);
  await expectMusicState(page, MUSIC_SHOWN);
}

test.describe('Controles do canto em rosa no Contato (#800)', () => {
  for (const path of ['/contato', '/en/contato']) {
    test(`${path}: voltar, casinha, idioma e música na cor dos links da página`, async ({
      page,
    }) => {
      await open(page, path);
      const pink = await contatoLinkColor(page);
      // O rosa, não o branco do texto do `bg-black` que o canto herdava.
      expect(pink).not.toBe(await bodyColor(page));
      await expectControlsColor(page, pink);
    });
  }

  test('/contato: o anel de foco da casinha é rosa (contraste AA sobre o preto)', async ({
    page,
  }) => {
    await open(page, '/contato');
    const pink = await contatoLinkColor(page);
    const home = page.locator('#home-button');
    await home.focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await expect(home).toBeFocused();
    await expect(home).toHaveCSS('outline-color', pink);
  });

  for (const path of ['/', '/about', '/archive', '/en/archive', '/pagina-que-nao-existe']) {
    test(`${path}: o canto continua na cor do texto da página`, async ({ page }) => {
      await open(page, path);
      const text = await bodyColor(page);
      for (const [name, locator] of Object.entries(controls(page))) {
        // Na Home o "voltar" e a casinha ficam escondidos, mas a cor deles também não muda.
        await expect(locator, `${name}: cor`).toHaveCSS('color', text);
      }
    });
  }

  test('do Contato à Home pela casinha e de volta, a cor segue a rota', async ({ page }) => {
    await open(page, '/contato');
    const pink = await contatoLinkColor(page);
    await expectControlsColor(page, pink);

    await page.locator('#home-button').click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.locator('body')).toHaveAttribute('data-bg-color', 'light');
    const text = await bodyColor(page);
    expect(text).not.toBe(pink);
    await expectControlsColor(page, text);

    await page.goBack();
    await expect(page).toHaveURL(/\/contato$/);
    await expect(page.locator('body')).toHaveAttribute('data-bg-color', 'black');
    await expectControlsColor(page, pink);
  });
});
