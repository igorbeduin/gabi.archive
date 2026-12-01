import { INVALID_CASE_SLUG } from './fixtures/invalid-case.mjs';
import { expect, test } from './fixtures/test';

/**
 * Cabeçalhos de segurança do HTML no Worker local (#554): página PT, página EN, 404 (as duas
 * línguas e o `Astro.rewrite` do case que não existe), o 503 controlado e o redirect do idioma. Cada
 * saída do middleware, uma a uma, está no `tests/unit/security-headers.test.ts`.
 */

const EXPECTED = {
  'x-content-type-options': 'nosniff',
  'content-security-policy': "frame-ancestors 'none'",
  'referrer-policy': 'strict-origin-when-cross-origin',
};

const PT = { 'accept-language': 'pt-BR,pt;q=0.9' };
const EN = { 'accept-language': 'en-US,en;q=0.9' };

test.describe('cabeçalhos de segurança (#554)', () => {
  test.beforeEach(() => {
    test.skip(
      test.info().project.name !== 'chromium',
      'cabeçalhos da resposta não dependem do navegador'
    );
  });

  for (const { path, status, lang } of [
    { path: '/', status: 200, lang: 'pt-BR' },
    { path: '/about', status: 200, lang: 'pt-BR' },
    { path: '/en', status: 200, lang: 'en' },
    { path: '/en/about', status: 200, lang: 'en' },
    { path: '/esta-pagina-nao-existe', status: 404, lang: 'pt-BR' },
    { path: '/en/esta-pagina-nao-existe', status: 404, lang: 'en' },
    { path: '/showcase/este-case-nao-existe', status: 404, lang: 'pt-BR' },
    { path: `/showcase/${INVALID_CASE_SLUG}`, status: 503, lang: 'pt-BR' },
  ]) {
    test(`${path} (${status}) responde com os três`, async ({ request }) => {
      const response = await request.get(path, { maxRedirects: 0, headers: PT });
      expect(response.status()).toBe(status);
      expect(response.headers()['content-type']).toContain('text/html');
      expect(await response.text()).toContain(`<html lang="${lang}"`);
      expect(response.headers()).toMatchObject(EXPECTED);
    });
  }

  test('o redirect do idioma também', async ({ request }) => {
    const response = await request.get('/about', { maxRedirects: 0, headers: EN });
    expect(response.status()).toBe(302);
    expect(response.headers().location).toBe('/en/about');
    expect(response.headers()).toMatchObject(EXPECTED);
  });

  test('robots.txt e sitemap.xml ficam sem a política de HTML', async ({ request }) => {
    for (const path of ['/robots.txt', '/sitemap.xml']) {
      const response = await request.get(path, { maxRedirects: 0 });
      expect(response.status(), path).toBe(200);
      expect(response.headers()['content-security-policy'], path).toBeUndefined();
    }
  });

  test('a navegação do ClientRouter continua sem recarregar e sem erro de CSP', async ({
    page,
  }) => {
    const blocked: string[] = [];
    page.on('console', (message) => {
      if (/content security policy/i.test(message.text())) {
        blocked.push(message.text());
      }
    });
    await page.goto('/about');
    await page.evaluate(() => {
      (window as unknown as { __sameDocument?: boolean }).__sameDocument = true;
    });
    await page.locator('#nav-trigger').click();
    await page.locator('#nav-drawer a[data-nav-href="/contato"]').click();
    await page.waitForURL((url) => url.pathname === '/contato');
    expect(
      await page.evaluate(
        () => (window as unknown as { __sameDocument?: boolean }).__sameDocument ?? false
      )
    ).toBe(true);
    expect(blocked).toEqual([]);
  });

  test('o navegador recusa a página num iframe, mesmo da própria origem', async ({ page }) => {
    // Sem o cabeçalho, o iframe da mesma origem abriria e o `contentDocument` seria o da página;
    // recusado, ele vira o documento de erro do navegador, que o pai não alcança (`null`).
    await page.route('**/e2e-embute', (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><iframe src="/about"></iframe>',
      })
    );
    await page.goto('/e2e-embute');
    await expect
      .poll(() =>
        page
          .locator('iframe')
          .evaluate((element) => (element as HTMLIFrameElement).contentDocument === null)
      )
      .toBe(true);
  });
});
