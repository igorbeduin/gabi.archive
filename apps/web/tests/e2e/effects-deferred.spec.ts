import { openHomeMenu } from './fixtures/settle';
import { expect, type Page, test } from './fixtures/test';

/**
 * Efeitos fora do caminho crítico (#550): trilha de pixels, tilt e giro no scroll, chaveiro,
 * música e RUM não são importados na carga. O script do componente só
 * agenda (`lib/defer-effect.ts`); o módulo do efeito, com o GSAP, chega depois da primeira pintura.
 */

/**
 * Textos que só existem no módulo de cada efeito (nunca no script do componente que o agenda).
 * Se um deles aparece no JS que a página carrega de saída, o efeito voltou ao caminho crítico.
 */
const EFFECT_MARKERS = {
  gsap: 'GreenSock',
  'pixel-trail': 'pixel-trail:create:start',
  'tilt-on-scroll': '--tilt-on-scroll-tilt',
  'rotate-on-scroll': 'rotateBound',
  'star-keychain-scroll': 'keychainBound',
  'music-player': 'gabi-music',
  'rum-client': '/api/rum',
  'web-vitals': 'prerenderingchange',
} as const;

type Effect = keyof typeof EFFECT_MARKERS;

/** Os módulos que a página carrega de saída: os `<script type="module">` e os imports estáticos. */
async function eagerModules(page: Page, path: string) {
  const response = await page.request.get(path);
  expect(response.ok()).toBe(true);
  const html = await response.text();
  const queue = [...html.matchAll(/<script type="module" src="([^"]+)"/g)].map((m) => m[1]);
  expect(queue.length).toBeGreaterThan(0);
  const modules = new Map<string, string>();
  while (queue.length > 0) {
    const url = queue.shift() as string;
    if (modules.has(url)) {
      continue;
    }
    const js = await (await page.request.get(url)).text();
    modules.set(url, js);
    // Import estático (`from"./x.js"` ou `import"./x.js"`); o `import()` dinâmico fica de fora.
    for (const match of js.matchAll(/(?:from|import)\s*["'`](\.\/[^"'`]+)["'`]/g)) {
      queue.push(new URL(match[1], new URL(url, 'http://localhost')).pathname);
    }
  }
  return { modules };
}

/**
 * O `@gabi/catalog` no JS da carga (#561): o cliente importa só subpaths de módulo folha
 * (`@gabi/catalog/locale`, `/hex-color`…). `$ZodError` é o nome que o zod dá à classe de erro (fica
 * como texto no bundle minificado). `gabi-archive-db` é o `kind` do `DatabaseIndexSchema`, um
 * `z.literal` no topo do `db-schemas.ts`, que só chega ao cliente pelo barrel. Os dois são ASCII: o
 * minificador não os escapa.
 */
const CATALOG_MARKERS = {
  zod: '$ZodError',
  'barrel do @gabi/catalog': 'gabi-archive-db',
} as const;

function catalogIn(modules: Map<string, string>): string[] {
  return Object.entries(CATALOG_MARKERS)
    .filter(([, marker]) => [...modules.values()].some((js) => js.includes(marker)))
    .map(([name]) => name);
}

function effectsIn(modules: Map<string, string>): Effect[] {
  return (Object.keys(EFFECT_MARKERS) as Effect[]).filter((effect) =>
    [...modules.values()].some((js) => js.includes(EFFECT_MARKERS[effect]))
  );
}

test.describe('efeitos depois da primeira pintura (#550)', () => {
  test.describe('JS da carga', () => {
    // Só o projeto `chromium`: é o HTML e o JS do servidor, não depende do navegador.
    test.beforeEach(() => {
      test.skip(test.info().project.name !== 'chromium', 'HTML e JS do servidor');
    });

    test('a Home não importa módulo de efeito na carga', async ({ page }) => {
      const { modules } = await eagerModules(page, '/');
      expect(effectsIn(modules)).toEqual([]);
    });

    test('o case não carrega o GSAP nem módulo de efeito na carga', async ({ page }) => {
      const { modules } = await eagerModules(page, '/showcase/leticia-piercer');
      // Rolagem nativa contínua (ADR 019, #722): o case não tem mais o `Observer` do GSAP.
      expect(effectsIn(modules)).toEqual([]);
    });

    for (const path of ['/', '/showcase/leticia-piercer', '/colagens', '/archive', '/en/about']) {
      test(`${path} não carrega o zod nem o barrel do @gabi/catalog (#561)`, async ({ page }) => {
        const { modules } = await eagerModules(page, path);
        expect(catalogIn(modules)).toEqual([]);
      });
    }
  });

  test('com o RUM na amostra, o rum-client entra só pelo import(), sem modulepreload', async ({
    page,
  }) => {
    test.skip(test.info().project.name !== 'chromium', 'o servidor com o RUM ligado é um só');
    // Servidor do `rum.spec.ts`: RUM ligado com 100% de amostragem.
    await page.goto('http://localhost:4327/about');
    await expect(page.locator('html')).toHaveAttribute('data-rum-sample', '1');
    await expect
      .poll(() =>
        page.evaluate(() =>
          performance
            .getEntriesByType('resource')
            .some((entry) => /\/rum-client\.[\w-]+\.js$/.test(entry.name))
        )
      )
      .toBe(true);
    const preloads = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLLinkElement>('link[rel="modulepreload"]')].map(
        (link) => link.href
      )
    );
    expect(preloads.filter((href) => href.includes('rum-client'))).toEqual([]);
  });

  test('os efeitos da Home começam depois da primeira pintura', async ({ page }) => {
    await page.goto('/');

    // Começam sozinhos, sem gesto: a página carregou, pintou e ficou ociosa.
    await expect(page.locator('[data-tilt-bound="true"]')).toHaveCount(3);
    await expect(page.locator('[data-rotate-bound="true"]').first()).toBeAttached();
    await expect(page.locator('[data-keychain-bound="true"]')).toHaveCount(1);
    await expect(page.locator('#pixel-trail-layer .pixel-trail-canvas')).toHaveCount(1);

    const timing = await page.evaluate(() => {
      const fcp = performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? null;
      const effects = performance
        .getEntriesByType('resource')
        .filter((entry) =>
          /\/_astro\/(gsap|pixel-trail|tilt-on-scroll|rotate-on-scroll|star-keychain-scroll)\.[\w-]+\.js$/.test(
            entry.name
          )
        )
        .map((entry) => ({
          name: new URL(entry.name).pathname.split('/').pop()?.split('.')[0],
          startTime: entry.startTime,
        }));
      return { fcp, effects };
    });

    expect(timing.fcp).not.toBeNull();
    expect(timing.effects.map((effect) => effect.name).sort()).toEqual([
      'gsap',
      'pixel-trail',
      'rotate-on-scroll',
      'star-keychain-scroll',
      'tilt-on-scroll',
    ]);
    for (const effect of timing.effects) {
      expect(effect.startTime, effect.name).toBeGreaterThan(timing.fcp as number);
    }
  });

  test('de volta à Home pelo ClientRouter, os efeitos religam uma vez', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('[data-tilt-bound="true"]')).toHaveCount(3);

    // O menu aparece no estado "menu", depois de um gesto (#705).
    await openHomeMenu(page);
    await page.locator('.collage__nav a[href="/about"]').click();
    await expect(page).toHaveURL(/\/about$/);
    await page.goBack();
    await expect(page).toHaveURL(/\/$/);

    await expect(page.locator('[data-tilt-bound="true"]')).toHaveCount(3);
    await expect(page.locator('[data-keychain-bound="true"]')).toHaveCount(1);
    // A trilha é persistida: continua uma só.
    await expect(page.locator('.pixel-trail-canvas')).toHaveCount(1);
  });

  test('com movimento reduzido, a trilha de pixels não começa', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    // O tilt liga mesmo assim (sem tween, `gsap.set`); depois dele a trilha já teria começado.
    await expect(page.locator('[data-tilt-bound="true"]')).toHaveCount(3);
    await page.mouse.move(200, 200);
    await page.mouse.move(400, 300);
    await expect(page.locator('.pixel-trail-canvas')).toHaveCount(0);
  });
});
