import { expect, type Page, test } from './fixtures/test';

/**
 * #279 — acessibilidade de idioma e de nova aba:
 * - texto de interface em inglês de propósito ("Let's talk!", "About me",
 *   "Archive") sai com `lang="en"` na página PT, para o leitor de tela não o
 *   pronunciar como português; na página EN o `lang` do `<html>` já basta;
 * - todo link com `target="_blank"` traz um texto visualmente oculto que avisa
 *   a nova aba, no idioma da página.
 */

const NEW_TAB = { pt: '(abre em nova aba)', en: '(opens in a new tab)' } as const;

async function expectNewTabNotice(page: Page, notice: string) {
  const external = page.locator('a[target="_blank"]');
  const count = await external.count();
  expect(count).toBeGreaterThan(0);
  for (let i = 0; i < count; i += 1) {
    const hidden = external.nth(i).locator('.visually-hidden');
    await expect(hidden).toHaveText(notice);
    // Oculto só na tela: recortado em 1×1 px, ainda no texto acessível do link.
    await expect(hidden).toHaveCSS('position', 'absolute');
    await expect(hidden).toHaveCSS('width', '1px');
  }
}

test.describe('idioma do texto em inglês na página PT (#279)', () => {
  test('/contato: o título "Let\'s talk!" tem lang="en"', async ({ page }) => {
    await page.goto('/contato');
    await expect(page.locator('html')).toHaveAttribute('lang', 'pt-BR');
    const title = page.getByRole('heading', { level: 1, name: "Let's talk!" });
    await expect(title).toHaveAttribute('lang', 'en');
  });

  test('/about: o título oculto "About me" tem lang="en"', async ({ page }) => {
    await page.goto('/about');
    const title = page.locator('h1.visually-hidden');
    await expect(title).toHaveText('About me');
    await expect(title).toHaveAttribute('lang', 'en');
  });

  test('menus: "About me" e "Archive" têm lang="en"; "Colagens" não', async ({ page }) => {
    await page.goto('/');
    const homeNav = page.locator('a.collage__nav-link');
    await expect(homeNav.filter({ hasText: 'About me' }).first()).toHaveAttribute('lang', 'en');
    await expect(homeNav.filter({ hasText: 'Archive' }).first()).toHaveAttribute('lang', 'en');
    await expect(homeNav.filter({ hasText: 'Colagens' }).first()).not.toHaveAttribute('lang');

    const drawer = page.locator('#nav-drawer');
    await expect(drawer.locator('a[data-nav-href="/about"]')).toHaveAttribute('lang', 'en');
    await expect(drawer.locator('a[data-nav-href="/archive"]')).toHaveAttribute('lang', 'en');
    await expect(drawer.locator('a[data-nav-href="/colagens"]')).not.toHaveAttribute('lang');
  });

  test('em EN o título da /contato não repete o lang', async ({ page }) => {
    await page.goto('/en/contato');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.locator('.contato-card h1')).not.toHaveAttribute('lang');
  });
});

test.describe('aviso de nova aba nos links externos (#279)', () => {
  for (const [path, notice] of [
    ['/contato', NEW_TAB.pt],
    ['/en/contato', NEW_TAB.en],
    ['/', NEW_TAB.pt],
    ['/en', NEW_TAB.en],
  ] as const) {
    test(`${path}: todo link em nova aba avisa "${notice}"`, async ({ page }) => {
      await page.goto(path);
      await expectNewTabNotice(page, notice);
    });
  }

  test('/contato: o link do Instagram é anunciado com o aviso', async ({ page }) => {
    await page.goto('/contato');
    await expect(
      page.getByRole('link', { name: 'Instagram (abre em nova aba)', exact: true })
    ).toHaveAttribute('target', '_blank');
    // O e-mail não abre aba nova e não leva o aviso.
    await expect(page.getByRole('link', { name: 'Email', exact: true })).not.toHaveAttribute(
      'target'
    );
  });
});
