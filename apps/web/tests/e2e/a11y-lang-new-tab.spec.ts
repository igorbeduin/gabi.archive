import { expect, type Page, test } from './fixtures/test';

/**
 * #279 — acessibilidade de idioma e de nova aba:
 * - texto de interface em inglês de propósito ("Let’s talk!", "About me",
 *   "Archive") sai com `lang="en"` na página PT, para o leitor de tela não o
 *   pronunciar como português; na página EN o `lang` do `<html>` já basta;
 * - todo link com `target="_blank"` traz um texto visualmente oculto que avisa
 *   a nova aba, no idioma da página.
 */

const NEW_TAB = { pt: '(abre em nova aba)', en: '(opens in a new tab)' } as const;

/** `requireSome`: a página tem de ter link externo (a `/contato`); a Home hoje não tem nenhum (#540). */
async function expectNewTabNotice(page: Page, notice: string, requireSome: boolean) {
  const external = page.locator('a[target="_blank"]');
  const count = await external.count();
  if (requireSome) {
    expect(count).toBeGreaterThan(0);
  }
  for (let i = 0; i < count; i += 1) {
    const hidden = external.nth(i).locator('.visually-hidden');
    await expect(hidden).toHaveText(notice);
    // Oculto só na tela: recortado em 1×1 px, ainda no texto acessível do link.
    await expect(hidden).toHaveCSS('position', 'absolute');
    await expect(hidden).toHaveCSS('width', '1px');
  }
}

test.describe('idioma do texto em inglês na página PT (#279)', () => {
  test('/contato: o título "Let’s talk!" tem lang="en"', async ({ page }) => {
    await page.goto('/contato');
    await expect(page.locator('html')).toHaveAttribute('lang', 'pt-BR');
    const title = page.getByRole('heading', { level: 1, name: 'Let’s talk!' });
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
  for (const [path, notice, requireSome] of [
    ['/contato', NEW_TAB.pt, true],
    ['/en/contato', NEW_TAB.en, true],
    // Os links externos da Home eram os do botão de contato, que saiu (#540).
    ['/', NEW_TAB.pt, false],
    ['/en', NEW_TAB.en, false],
  ] as const) {
    // Na Home só vale o "se houver": hoje ela não tem link em nova aba.
    const name = requireSome
      ? `${path}: todo link em nova aba avisa "${notice}"`
      : `${path}: se houver link em nova aba, avisa "${notice}"`;
    test(name, async ({ page }) => {
      await page.goto(path);
      await expectNewTabNotice(page, notice, requireSome);
    });
  }

  test('/contato: o link do Instagram é anunciado com o aviso', async ({ page }) => {
    await page.goto('/contato');
    await expect(
      page.getByRole('link', { name: 'Instagram (abre em nova aba)', exact: true })
    ).toHaveAttribute('target', '_blank');
    // O e-mail não é link (#713): abre a caixinha na página, sem aba nova e sem o aviso.
    const email = page.locator('[data-contact-link="email"]');
    await expect(email).toHaveText('Email');
    await expect(email).not.toHaveAttribute('target');
    await expect(email).not.toHaveAttribute('href');
  });
});
