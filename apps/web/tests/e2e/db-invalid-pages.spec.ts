import { INVALID_DOCUMENT_PATH, INVALID_DOCUMENT_SENTINEL } from './fixtures/invalid-document.mjs';
import { expect, test } from './fixtures/test';

/**
 * #742 (ADR 011): uma leitura do banco que falha em qualquer página pública responde o 503
 * `no-store` do middleware, nunca um 200 com o HTML cortado. O Astro manda a resposta em streaming,
 * e uma leitura feita num componente (o `Layout`, os `pages-content/*`) ou numa página importada por
 * outra (`pages/en/*`) falhava depois do primeiro byte.
 *
 * O servidor do fixture serve um documento inválido a pedido (`invalid-document.mjs`). A troca vale
 * para o servidor inteiro; por isso esta spec é o projeto `db-invalid-pages` do
 * `playwright.config.ts`, que roda em série e antes dos projetos de navegador, e cada teste volta ao
 * fixture no fim.
 */

test.describe.configure({ mode: 'default' });

const CATALOG = 'http://localhost:4399';

async function setInvalidDocument(documentPath: string | null): Promise<void> {
  const query = documentPath === null ? '' : `?${new URLSearchParams({ document: documentPath })}`;
  const res = await fetch(`${CATALOG}${INVALID_DOCUMENT_PATH}${query}`);
  expect(res.status, 'troca do documento do fixture').toBe(204);
}

test.afterEach(async () => {
  await setInvalidDocument(null);
});

/** Um case de cada diretório e uma rota inexistente (a 404 também usa o `Layout`). */
const SITE_PAGES = [
  '/',
  '/about',
  '/contato',
  '/branding',
  '/trabalhos',
  '/archive',
  '/colagens',
  '/showcase/langart',
  '/showcase/a-leste',
  '/rota-que-nao-existe',
];

/** Documento → páginas que o leem. */
const CASES: Array<[string, string[]]> = [
  ['site.json', SITE_PAGES],
  ['archive.manifest.json', ['/archive']],
  ['branding.manifest.json', ['/branding', '/showcase/langart']],
  ['trabalhos.manifest.json', ['/trabalhos', '/showcase/a-leste']],
  ['colagens.manifest.json', ['/colagens']],
];

const withLocales = (paths: string[]) =>
  paths.flatMap((path) => [path, `/en${path === '/' ? '' : path}`]);

for (const [documentPath, paths] of CASES) {
  test(`${documentPath} inválido: as páginas que o leem respondem 503 no-store`, async ({
    request,
  }) => {
    await setInvalidDocument(documentPath);
    const failures: string[] = [];
    for (const path of withLocales(paths)) {
      let status: number;
      let cacheControl: string | undefined;
      let html: string;
      try {
        const response = await request.get(path, { maxRedirects: 0 });
        status = response.status();
        cacheControl = response.headers()['cache-control'];
        html = await response.text();
      } catch (err) {
        // Corpo cortado no meio do stream: a leitura da resposta falha.
        failures.push(`${path}: resposta quebrada (${(err as Error).message.split('\n')[0]})`);
        continue;
      }
      if (
        status !== 503 ||
        cacheControl !== 'no-store' ||
        !html.includes('O site está fora do ar por um instante.') ||
        html.includes(INVALID_DOCUMENT_SENTINEL)
      ) {
        failures.push(`${path}: ${status} cache-control=${cacheControl} (${html.length} bytes)`);
      }
    }
    expect(failures).toEqual([]);
  });
}

test('com o fixture de volta, as mesmas páginas respondem 200 com o HTML inteiro', async ({
  request,
}) => {
  const failures: string[] = [];
  for (const path of withLocales(SITE_PAGES)) {
    const response = await request.get(path, { maxRedirects: 0 });
    const expected = path.endsWith('/rota-que-nao-existe') ? 404 : 200;
    const html = await response.text();
    if (response.status() !== expected || !html.trimEnd().endsWith('</html>')) {
      failures.push(`${path}: ${response.status()} (${html.length} bytes)`);
    }
  }
  expect(failures).toEqual([]);
});
