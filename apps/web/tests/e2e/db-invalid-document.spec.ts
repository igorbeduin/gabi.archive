import { INVALID_CASE_SENTINEL, INVALID_CASE_SLUG } from './fixtures/invalid-case.mjs';
import { expect, test } from './fixtures/test';

/**
 * Documento inválido no banco (#475): o fixture do E2E (`catalog-server.mjs`) lista no índice um
 * case com um bloco de texto acima do limite do schema. A página dele responde o mesmo 503
 * controlado do R2 fora do ar ("fora do ar por um instante", `no-store`), não um 500 genérico, e
 * nada do documento chega à resposta.
 */
test.describe('documento inválido no banco (#475)', () => {
  // Resposta HTTP, não depende do navegador: só o projeto `chromium`.
  test.beforeEach(() => {
    test.skip(test.info().project.name !== 'chromium', 'resposta HTTP, não depende do navegador');
  });

  for (const prefix of ['', '/en']) {
    test(`${prefix}/showcase do case inválido responde 503 com a página controlada`, async ({
      request,
    }) => {
      const response = await request.get(`${prefix}/showcase/${INVALID_CASE_SLUG}`, {
        maxRedirects: 0,
      });
      expect(response.status()).toBe(503);
      expect(response.headers()['cache-control']).toBe('no-store');
      expect(response.headers()['retry-after']).toBe('30');
      expect(response.headers()['content-type']).toContain('text/html');
      const html = await response.text();
      expect(html).toContain('O site está fora do ar por um instante.');
      expect(html).toContain('<meta name="robots" content="noindex">');
      expect(html).not.toContain(INVALID_CASE_SENTINEL);
    });
  }

  test('o case inválido não derruba os outros nem entra no sitemap', async ({ request }) => {
    const valid = await request.get('/showcase/langart', { maxRedirects: 0 });
    expect(valid.status()).toBe(200);
    const sitemap = await request.get('/sitemap.xml', { maxRedirects: 0 });
    expect(sitemap.status()).toBe(200);
    expect(await sitemap.text()).not.toContain(INVALID_CASE_SLUG);
  });
});
