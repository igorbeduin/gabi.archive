import { settlePage } from './fixtures/settle';
import { devices, expect, test } from './fixtures/test';

/**
 * LCP da flor do menu fora da Home (#602). No celular, com a mídia do R2 bloqueada no
 * laboratório, o LCP de `/colagens`, `/archive` e dos cases é a flor (`flor-menu-tinta-240.webp`,
 * #748). Dois ajustes, cada um com a prova determinística aqui:
 *
 * 1. A flor sai com `fetchpriority="high"` fora da Home: sem a dica, o navegador a pedia depois de
 *    todos os scripts do `<head>` (`lcp-discovery-insight` reprovava). Na Home ela fica escondida e
 *    não ganha a dica: lá as imagens com prioridade alta são as três da #599
 *    (`home-lcp-priority.spec.ts` conta exatamente 3).
 * 2. Os cursores pixelados (#544) só existem com um ponteiro fino: no toque, os PNG/SVG pedidos logo
 *    depois do CSS entravam no caminho do LCP simulado. Com mouse, `pixel-cursors.spec.ts` continua
 *    provando os cursores.
 */

/** As três rotas da issue e uma de cada família que também mostra a flor. */
const FLOWER_ROUTES = [
  '/colagens',
  '/archive',
  '/showcase/leticia-piercer',
  '/en/archive',
  '/about',
  '/trabalhos',
];

const HOME_PATHS = ['/', '/en'];

/** Os arquivos dos cursores pixelados (`global.scss`). */
const CURSOR_IMAGE = /\/images\/cursor[\w-]*\.(png|svg)$/;

const chromiumOnly = () =>
  test.skip(test.info().project.name !== 'chromium', 'o HTML do servidor não depende do navegador');

test.describe('flor do menu com prioridade alta fora da Home (#602)', () => {
  for (const path of FLOWER_ROUTES) {
    test(`em ${path}, a flor sai com fetchpriority=high e sem lazy`, async ({ page }) => {
      chromiumOnly();
      await page.goto(path);
      const flower = page.locator('#nav-trigger img.nav-trigger__icon');
      await expect(flower).toHaveCount(1);
      // Atributo do SSR: nenhum script mexe nele.
      await expect(flower).toHaveAttribute('fetchpriority', 'high');
      await expect(flower).not.toHaveAttribute('loading', 'lazy');
    });
  }

  for (const path of HOME_PATHS) {
    test(`em ${path}, a flor escondida fica sem a dica de prioridade`, async ({ page }) => {
      chromiumOnly();
      await page.addInitScript(() => {
        localStorage.setItem('gabi-debug', '0');
      });
      await page.goto(path);
      const flower = page.locator('#nav-trigger img.nav-trigger__icon');
      await expect(flower).toHaveCount(1);
      await expect(flower).not.toHaveAttribute('fetchpriority');
    });
  }
});

test.describe('cursores pixelados só com ponteiro fino (#602)', () => {
  // Celular de toque (Pixel 5: `hasTouch`, `isMobile`) sobre o projeto `chromium`. O
  // `defaultBrowserType` do descritor não pode ir num `test.use` dentro de um `describe`.
  const { defaultBrowserType: _browser, ...pixel5 } = devices['Pixel 5'];
  test.use(pixel5);
  test.skip(({ browserName }) => browserName === 'firefox', 'o Firefox não aceita isMobile');

  for (const path of ['/colagens', '/archive', '/showcase/leticia-piercer']) {
    test(`no toque, ${path} não pede as imagens dos cursores`, async ({ page }) => {
      test.skip(test.info().project.name !== 'chromium', 'o Pixel 5 é Chromium; basta um projeto');
      const cursorRequests: string[] = [];
      page.on('request', (request) => {
        const { pathname } = new URL(request.url());
        if (CURSOR_IMAGE.test(pathname)) {
          cursorRequests.push(pathname);
        }
      });
      await page.goto(path);
      await settlePage(page);

      // A premissa: a emulação de toque não tem ponteiro fino.
      expect(await page.evaluate(() => matchMedia('(any-pointer: fine)').matches)).toBe(false);
      expect(cursorRequests, 'imagens de cursor pedidas no toque').toEqual([]);
      const cursor = await page
        .locator('#nav-trigger')
        .evaluate((el) => getComputedStyle(el).cursor);
      expect(cursor).not.toContain('/images/cursor');
    });
  }
});
