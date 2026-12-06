import { SITE_ORIGIN as ORIGIN } from './fixtures/site-origin';
import { expect, test } from './fixtures/test';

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
        `${ORIGIN}${enPath(route.path)}`
      );
      await expect(page.locator('link[rel="alternate"][hreflang="pt"]')).toHaveAttribute(
        'href',
        `${ORIGIN}${route.path}`
      );
      await expect(page.locator('link[rel="alternate"][hreflang="x-default"]')).toHaveAttribute(
        'href',
        `${ORIGIN}${route.path}`
      );
    });
  }

  test('a mesma rota em PT continua em português', async ({ page }) => {
    await page.goto('/trabalhos');
    await expect(page.locator('html')).toHaveAttribute('lang', 'pt-BR');
    await expect(page).toHaveTitle('Trabalhos Selecionados | gabi.archive');
    await expect(page.locator('link[rel="alternate"][hreflang="en"]')).toHaveAttribute(
      'href',
      `${ORIGIN}/en/trabalhos`
    );
  });

  test('título oculto da Home em inglês em /en e igual em / (#736)', async ({ page }) => {
    await page.goto('/en');
    await expect(page.locator('#home-heading')).toHaveText(
      'Gabi — Graphic Designer and Multimedia Artist'
    );

    await page.goto('/');
    await expect(page.locator('#home-heading')).toHaveText(
      'Gabi — Designer gráfico e artista multimídia'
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
  }) => {
    await page.goto('/en/about');
    await page.locator('#nav-trigger').click();
    await page.locator('#nav-drawer a[data-nav-href="/contato"]').click();
    await page.waitForURL((url) => url.pathname === '/en/contato');
    await expect(page).toHaveTitle('Contact | gabi.archive');
    await expect(page.locator('#return-button')).toHaveAttribute('aria-label', 'Back');
    await expect(page.locator('#nav-drawer [data-nav-href="/contato"]')).toHaveAttribute(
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

/**
 * Barras repetidas no caminho (#558): o servidor as junta (Astro), mas o `syncHrefs` do seletor
 * remonta o link com o `window.location.pathname`, que as mantém. O link do idioma ficava
 * `//example.com`, outro site.
 */
test.describe('caminho com barras repetidas não leva a outro site (#558)', () => {
  for (const path of ['/en//example.com', '/en///example.com/x']) {
    test(`${path}: nenhum link sai da origem depois do script da página`, async ({ page }) => {
      await page.goto(`${path}?sync=1`);
      // Sem isto o teste não provaria nada: o caminho tem de chegar ao script com as barras.
      expect(new URL(page.url()).pathname).toBe(path);

      // O `href` do servidor não tem a query; quem a acrescenta é o `syncHrefs`. Com ela no
      // atributo, o script já rodou.
      const link = page.locator('[data-locale-switch] [data-locale-option="pt"]');
      await expect(link).toHaveAttribute('href', /\?sync=1$/);
      const resolved = new URL(await link.evaluate((el) => (el as HTMLAnchorElement).href));
      expect(resolved.origin).toBe(new URL(page.url()).origin);
      expect(resolved.pathname).toBe(path.replace(/^\/en\/+/, '/'));

      // E nenhum outro `href` da página: o canonical e os alternates, o menu, o "voltar".
      const hrefs = await page.locator('[href]').evaluateAll((els) =>
        els.map((el) => ({
          raw: el.getAttribute('href') ?? '',
          host: new URL(el.getAttribute('href') ?? '', document.baseURI).hostname,
        }))
      );
      expect(hrefs.length).toBeGreaterThan(0);
      expect(
        hrefs.filter(({ raw, host }) => raw.startsWith('//') || host === 'example.com')
      ).toEqual([]);
    });
  }

  // Só a forma com o idioma: um caminho que começa com `//` vira host no servidor de teste e chega
  // ao Worker como `/`. O redirect de `//…` é provado no unitário (`localeRedirect`).
  for (const path of ['/en//example.com']) {
    test(`${path}: nenhum Location sai da origem`, async ({ request, baseURL }) => {
      const origin = new URL(baseURL ?? '').origin;
      const visits: Record<string, string>[] = [
        { 'accept-language': 'en-US' },
        { 'accept-language': 'pt-BR' },
        { 'accept-language': 'pt-BR', cookie: 'gabi-locale=en' },
        { 'accept-language': 'en-US', cookie: 'gabi-locale=pt' },
      ];
      for (const headers of visits) {
        // URL absoluta: com a base, `//example.com` seria resolvido como outro host.
        const response = await request.get(`${origin}${path}`, { headers, maxRedirects: 0 });
        const location = response.headers().location ?? '/';
        expect(location.startsWith('//'), location).toBe(false);
        expect(new URL(location, `${origin}${path}`).origin, location).toBe(origin);
      }
    });
  }
});
