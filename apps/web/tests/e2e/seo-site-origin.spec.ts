import { SITE_ORIGIN as ORIGIN } from './fixtures/site-origin';
import { expect, type Page, R2_PUBLIC, test } from './fixtures/test';

/**
 * A origem anunciada (#653): canonical, `og:url`, `og:image`, `twitter:image`, `hreflang` e JSON-LD
 * apontam para a origem do build (`buildSiteOrigin`, padrão `https://gabi-archive.beduinigor.workers.dev`),
 * e nunca para `gabi.archive`, host que não resolve. A imagem de um case é a exceção esperada: vem
 * do CDN da mídia. O servidor do E2E é local, então o host da requisição nunca entra nessas URLs.
 *
 * O resto já está nas specs vizinhas, com a mesma origem: o canonical e os `hreflang` de cada rota em
 * inglês em `i18n.spec.ts`, e o `/sitemap.xml` (toda URL na origem) e o `/robots.txt` em
 * `seo-sitemap-robots.spec.ts`.
 */
const PAGES = [
  { path: '/', home: '/', about: '/about', type: 'WebSite' },
  { path: '/en', home: '/en', about: '/en/about', type: 'WebSite' },
  { path: '/showcase/leticia-piercer', home: '/', about: '/about', type: 'CreativeWork' },
] as const;

/** A imagem padrão de compartilhamento (#555): captura da Home, publicada com nome novo. */
const OG_IMAGE = '/images/og-home-2026-12.jpg';

const at = (path: string) => new URL(path, ORIGIN).toString();

async function attr(page: Page, selector: string, name: string): Promise<string> {
  const value = await page.locator(selector).getAttribute(name);
  expect(value, selector).toBeTruthy();
  return value ?? '';
}

test.describe('origem anunciada (#653)', () => {
  for (const route of PAGES) {
    test(`${route.path}: canonical, og, hreflang e JSON-LD na origem`, async ({ page }) => {
      const response = await page.goto(route.path);
      expect(response?.status()).toBe(200);

      const canonical = await attr(page, 'link[rel="canonical"]', 'href');
      expect(canonical).toBe(at(route.path));
      expect(await attr(page, 'meta[property="og:url"]', 'content')).toBe(canonical);
      const alternates = await page
        .locator('link[rel="alternate"][hreflang]')
        .evaluateAll((links) => links.map((link) => link.getAttribute('href') ?? ''));
      expect(alternates).toHaveLength(3);
      for (const href of alternates) {
        expect(href.startsWith(`${ORIGIN}/`), href).toBe(true);
      }

      const ogImage = await attr(page, 'meta[property="og:image"]', 'content');
      expect(await attr(page, 'meta[name="twitter:image"]', 'content')).toBe(ogImage);
      // A imagem padrão é um arquivo do próprio site (`/images/og-home-2026-12.jpg` no site.json do
      // fixture, a captura da Home da #555); a do case, uma chave do banco servida pelo CDN.
      if (route.type === 'WebSite') {
        expect(ogImage).toBe(at(OG_IMAGE));
      } else {
        expect(ogImage).toMatch(R2_PUBLIC);
      }

      const jsonLd = JSON.parse(
        (await page.locator('script[type="application/ld+json"]').textContent()) ?? '{}'
      );
      expect(jsonLd['@type']).toBe(route.type);
      expect(jsonLd.image).toBe(ogImage);
      expect(jsonLd.author.url).toBe(at(route.about));
      // A Home do idioma: o `url` do `WebSite`, ou o `isPartOf` do `CreativeWork`.
      expect(jsonLd.isPartOf?.url ?? jsonLd.url).toBe(at(route.home));
      if (route.type === 'CreativeWork') {
        expect(jsonLd.url).toBe(canonical);
      }

      // Nada do head nem do JSON-LD sobra no host antigo.
      expect(await page.locator('head').innerHTML()).not.toContain('https://gabi.archive/');
    });
  }

  test('a og:image padrão abre no próprio site', async ({ request }) => {
    // Resposta HTTP: só no projeto `chromium` (o "Mobile Chrome" também é `chromium`).
    test.skip(test.info().project.name !== 'chromium', 'resposta HTTP, não depende do navegador');
    const response = await request.get(OG_IMAGE);
    expect(response.status()).toBe(200);
    expect(response.headers()['content-type']).toContain('image/jpeg');
  });
});
