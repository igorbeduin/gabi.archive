import { expect, test } from '@playwright/test';

/**
 * Site bilíngue (#70, ADR 014): PT sem prefixo, EN em `/en/*` com os mesmos
 * slugs, redirect da primeira visita por `Accept-Language` no servidor e
 * escolha manual no cookie `gabi-locale`.
 */

const ROUTES = [
  { path: '/', title: 'Home' },
  { path: '/about', title: 'About Me' },
  { path: '/archive', title: 'Archive' },
  { path: '/colagens', title: 'Collages' },
  { path: '/branding', title: 'Branding' },
  { path: '/trabalhos', title: 'Selected Works' },
  { path: '/contato', title: 'Contact' },
  { path: '/showcase/leticia-piercer', title: null },
] as const;

const enPath = (path: string) => (path === '/' ? '/en' : `/en${path}`);

test.describe('rotas em inglês', () => {
  for (const route of ROUTES) {
    test(`${enPath(route.path)} responde em inglês com hreflang`, async ({ page }) => {
      const response = await page.goto(enPath(route.path));
      expect(response?.status()).toBe(200);
      await expect(page.locator('html')).toHaveAttribute('lang', 'en');
      if (route.title) {
        await expect(page).toHaveTitle(`${route.title} | gabi.archive`);
      }
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
        'href',
        `https://gabi.archive${enPath(route.path)}`
      );
      await expect(page.locator('link[rel="alternate"][hreflang="pt"]')).toHaveAttribute(
        'href',
        `https://gabi.archive${route.path}`
      );
      await expect(page.locator('link[rel="alternate"][hreflang="x-default"]')).toHaveAttribute(
        'href',
        `https://gabi.archive${route.path}`
      );
    });
  }

  test('a mesma rota em PT continua em português', async ({ page }) => {
    await page.goto('/trabalhos');
    await expect(page.locator('html')).toHaveAttribute('lang', 'pt-BR');
    await expect(page).toHaveTitle('Trabalhos Selecionados | gabi.archive');
    await expect(page.locator('link[rel="alternate"][hreflang="en"]')).toHaveAttribute(
      'href',
      'https://gabi.archive/en/trabalhos'
    );
  });

  test('menu da Home em inglês, sem traduzir Archive e Branding', async ({ page }) => {
    await page.goto('/en');
    const nav = page.locator('.collage__nav');
    await expect(nav).toContainText('Collages');
    await expect(nav).toContainText('Selected');
    await expect(nav).toContainText('Works');
    await expect(nav).toContainText('Contact');
    await expect(nav).toContainText('Archive');
    await expect(nav).toContainText('Branding');
    await expect(nav.locator('a[href="/en/archive"]')).toHaveCount(1);
    await expect(nav.locator('a[href="/archive"]')).toHaveCount(0);
  });

  test('menu da flor, "voltar" e Colagens em inglês', async ({ page }) => {
    await page.goto('/en/colagens');
    await expect(page.locator('#return-button')).toHaveAttribute('aria-label', 'Back');
    await expect(page.locator('#return-button')).toHaveAttribute('href', '/en');
    await expect(page.locator('#nav-trigger')).toHaveAttribute(
      'aria-label',
      'Open navigation menu'
    );
    await expect(page.locator('#nav-drawer a[data-nav-href="/about"]')).toHaveAttribute(
      'href',
      '/en/about'
    );
    await expect(page.locator('[data-colagens-reset]')).toHaveText('start over');
    await expect(page.locator('.colagens__title')).toContainText('Make');
    await expect(page.locator('.colagens__title')).toContainText('Collage');
  });

  test('404 em inglês sob /en', async ({ page }) => {
    const response = await page.goto('/en/esta-pagina-nao-existe');
    expect(response?.status()).toBe(404);
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.locator('.not-found__title')).toHaveText('This page does not exist.');
  });
});

test.describe('primeira visita e escolha manual', () => {
  test('navegador em inglês vai para /en sem passar pela página PT', async ({ browser }) => {
    const context = await browser.newContext({ locale: 'en-US' });
    const page = await context.newPage();
    const response = await page.goto('/about');
    expect(response?.request().redirectedFrom()?.url()).toMatch(/\/about$/);
    expect(new URL(page.url()).pathname).toBe('/en/about');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await context.close();
  });

  test('navegador em português fica no PT', async ({ page }) => {
    await page.goto('/about');
    expect(new URL(page.url()).pathname).toBe('/about');
    await expect(page.locator('html')).toHaveAttribute('lang', 'pt-BR');
  });

  test('seletor leva para a mesma página no outro idioma e a escolha é lembrada', async ({
    browser,
  }) => {
    const context = await browser.newContext({ locale: 'en-US' });
    const page = await context.newPage();
    await page.goto('/archive');
    expect(new URL(page.url()).pathname).toBe('/en/archive');

    const pt = page.locator('[data-locale-switch] [data-locale-option="pt"]');
    await expect(pt).toHaveAttribute('href', '/archive');
    await pt.click();
    await page.waitForURL((url) => url.pathname === '/archive');
    await expect(page.locator('html')).toHaveAttribute('lang', 'pt-BR');

    const cookies = await context.cookies();
    expect(cookies.find((c) => c.name === 'gabi-locale')?.value).toBe('pt');

    // Escolha manual prevalece sobre o navegador em inglês.
    await page.goto('/contato');
    expect(new URL(page.url()).pathname).toBe('/contato');
    await expect(page.locator('html')).toHaveAttribute('lang', 'pt-BR');

    // E de volta ao inglês pelo seletor, já em outra rota.
    await page.locator('[data-locale-switch] [data-locale-option="en"]').click();
    await page.waitForURL((url) => url.pathname === '/en/contato');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await context.close();
  });

  test('Voltar depois de trocar o idioma traz menu e "voltar" no idioma da página', async ({
    page,
  }) => {
    await page.goto('/en/archive');
    await page.locator('[data-locale-switch] [data-locale-option="pt"]').click();
    await page.waitForURL((url) => url.pathname === '/archive');
    await expect(page.locator('#return-button')).toHaveAttribute('aria-label', 'Voltar');

    await page.goBack();
    await page.waitForURL((url) => url.pathname === '/en/archive');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.locator('#return-button')).toHaveAttribute('aria-label', 'Back');
    await expect(page.locator('#nav-drawer a[data-nav-href="/about"]')).toHaveAttribute(
      'href',
      '/en/about'
    );
  });
});

test.describe('navegação no cliente em inglês', () => {
  test('menu da flor leva a outra rota EN sem perder o idioma dos persistidos', async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, 'drawer opens as a horizontal bar sized for desktop');
    await page.goto('/en/about');
    await page.locator('#nav-trigger').click();
    await page.locator('#nav-drawer a[data-nav-href="/contato"]').click();
    await page.waitForURL((url) => url.pathname === '/en/contato');
    await expect(page).toHaveTitle('Contact | gabi.archive');
    await expect(page.locator('#return-button')).toHaveAttribute('aria-label', 'Back');
    await expect(page.locator('#nav-drawer a[data-nav-href="/contato"]')).toHaveAttribute(
      'aria-current',
      'page'
    );
    await expect(page.locator('#nav-drawer a[data-nav-href="/about"]')).toHaveAttribute(
      'href',
      '/en/about'
    );
    await expect(page.locator('[data-locale-switch] [data-locale-option="pt"]')).toHaveAttribute(
      'href',
      '/contato'
    );
  });

  test('lightbox do Acervo em inglês', async ({ page }) => {
    await page.goto('/en/archive');
    await expect(page.locator('[data-archive-lightbox]')).toHaveAttribute(
      'aria-label',
      'Archive item detail'
    );
    await expect(page.locator('[data-archive-lightbox-close]')).toHaveAttribute(
      'aria-label',
      'Close'
    );
  });
});
