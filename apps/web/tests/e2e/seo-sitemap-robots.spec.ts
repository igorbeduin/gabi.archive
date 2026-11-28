import { SITE_ORIGIN as ORIGIN } from './fixtures/site-origin';
import { expect, type Page, test } from './fixtures/test';

/**
 * SEO técnico (#547): `/sitemap.xml` e `/robots.txt` próprios, servidos pelo Worker com o banco
 * (no E2E, o fixture em `localhost:4399`), e o JSON-LD da Home e dos cases.
 */

/** Os `<loc>` do sitemap, na ordem. */
function locsOf(xml: string): string[] {
  return [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1] ?? '');
}

test.describe('sitemap e robots (#547)', () => {
  // Só o projeto `chromium`: o `browserName` do "Mobile Chrome" também é `chromium`.
  test.beforeEach(() => {
    test.skip(test.info().project.name !== 'chromium', 'resposta HTTP, não depende do navegador');
  });

  test('/sitemap.xml lista as páginas fixas e os cases do banco, em PT e EN', async ({
    request,
  }) => {
    const response = await request.get('/sitemap.xml', { maxRedirects: 0 });
    expect(response.status()).toBe(200);
    expect(response.headers()['content-type']).toContain('application/xml');
    const xml = await response.text();
    const locs = locsOf(xml);
    for (const path of ['/', '/about', '/archive', '/branding', '/trabalhos', '/contato']) {
      expect(locs).toContain(new URL(path, ORIGIN).toString());
    }
    expect(locs).toContain(`${ORIGIN}/en`);
    expect(locs).toContain(`${ORIGIN}/showcase/leticia-piercer`);
    expect(locs).toContain(`${ORIGIN}/en/showcase/a-leste`);
    expect(xml).toContain(
      `<xhtml:link rel="alternate" hreflang="en" href="${ORIGIN}/en/showcase/a-leste"/>`
    );
    // Toda URL do sitemap (os <loc> e os alternates) na origem anunciada do build (#653).
    const hrefs = [...xml.matchAll(/<xhtml:link [^>]*href="([^"]+)"/g)].map((match) => match[1]);
    for (const url of [...locs, ...hrefs]) {
      expect(url?.startsWith(`${ORIGIN}/`), url).toBe(true);
    }
    // Sem <lastmod> enquanto o índice dá a mesma data a tudo (#547).
    expect(xml).not.toContain('<lastmod>');
    expect(xml).not.toMatch(/admin|debug|\/404\b|\/api\//);
  });

  test('cada case do sitemap abre (200), em PT e em EN', async ({ request }) => {
    const xml = await (await request.get('/sitemap.xml')).text();
    const cases = locsOf(xml).filter((loc) => loc.includes('/showcase/'));
    expect(cases.length).toBeGreaterThan(0);
    for (const loc of cases) {
      const { pathname } = new URL(loc);
      const response = await request.get(pathname, { maxRedirects: 0 });
      expect(response.status(), pathname).toBe(200);
    }
  });

  test('/robots.txt libera o site e aponta o sitemap', async ({ request }) => {
    const response = await request.get('/robots.txt', { maxRedirects: 0 });
    expect(response.status()).toBe(200);
    expect(response.headers()['content-type']).toContain('text/plain');
    expect(await response.text()).toBe(
      `User-agent: *\nAllow: /\n\nSitemap: ${ORIGIN}/sitemap.xml\n`
    );
  });

  test('navegador em inglês não é mandado para /en/sitemap.xml nem /en/robots.txt', async ({
    request,
  }) => {
    for (const path of ['/sitemap.xml', '/robots.txt']) {
      const response = await request.get(path, {
        maxRedirects: 0,
        headers: { 'accept-language': 'en-US,en;q=0.9' },
      });
      expect(response.status(), path).toBe(200);
      // Sem idioma: a mesma resposta para todos, que um cache compartilhado pode guardar.
      expect(response.headers().vary ?? '', path).not.toMatch(/accept-language/i);
      expect(response.headers()['cache-control'], path).toBe('public, max-age=3600');
    }
  });
});

test.describe('JSON-LD (#547)', () => {
  const jsonLdOf = async (page: Page) =>
    JSON.parse((await page.locator('script[type="application/ld+json"]').textContent()) ?? '{}');

  test('Home: WebSite com o nome do site e a autora do site.json', async ({ page }) => {
    await page.goto('/');
    const data = await jsonLdOf(page);
    expect(data['@type']).toBe('WebSite');
    expect(data.name).toBe('gabi.archive');
    expect(data.url).toBe(`${ORIGIN}/`);
    expect(data.author).toMatchObject({
      '@type': 'Person',
      name: 'Gabi',
      url: `${ORIGIN}/about`,
      sameAs: ['https://instagram.com/PLACEHOLDER_pessoal', 'https://example.com/PLACEHOLDER_site'],
    });
  });

  test('case: CreativeWork com título, imagem e autora', async ({ page }) => {
    await page.goto('/en/showcase/leticia-piercer');
    const data = await jsonLdOf(page);
    expect(data['@type']).toBe('CreativeWork');
    expect(data.name).toBe('Leticila Piercer');
    expect(data.url).toBe(`${ORIGIN}/en/showcase/leticia-piercer`);
    expect(data.image).toContain('leticia-piercer-01.png');
    expect(data.inLanguage).toBe('en');
    expect(data.author).toMatchObject({ '@type': 'Person', name: 'Gabi' });
  });
});
