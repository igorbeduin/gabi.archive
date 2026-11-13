import type { Locator } from '@playwright/test';
import { expect, test } from './fixtures/test';

/**
 * Layout do "Sobre mim" como no Figma (tela `SOBREMIM`, nó `1:176`, #353). As medidas são as da
 * issue, em px num quadro de 1920 × 1080, com a tolerância de ~10 px do aceite.
 */

const TOLERANCE = 10;

async function topLeft(locator: Locator): Promise<{ x: number; y: number }> {
  const box = await locator.boundingBox();
  if (!box) {
    throw new Error('elemento sem caixa');
  }
  return { x: box.x, y: box.y };
}

async function expectAt(locator: Locator, x: number, y: number): Promise<void> {
  const box = await topLeft(locator);
  expect(Math.abs(box.x - x), `x de ${box.x} para ${x}`).toBeLessThanOrEqual(TOLERANCE);
  expect(Math.abs(box.y - y), `y de ${box.y} para ${y}`).toBeLessThanOrEqual(TOLERANCE);
}

test.describe('Sobre mim como no Figma (#353)', () => {
  test.use({ viewport: { width: 1920, height: 1080 } });

  test.beforeEach(({ isMobile }) => {
    test.skip(isMobile, 'o quadro do Figma é o do desktop');
  });

  test('blocos nas posições e tamanhos do Figma, sem linha divisória', async ({ page }) => {
    await page.goto('/about');

    const manifesto = page.locator('.about-panel__manifesto');
    await expectAt(manifesto, 299, 321);
    await expect(manifesto).toHaveCSS('font-size', '28px');
    const clients = page.locator('.about-panel__clients');
    // Sem invadir a coluna de Clientes.
    const manifestoBox = await manifesto.boundingBox();
    expect((manifestoBox?.x ?? 0) + (manifestoBox?.width ?? 0)).toBeLessThan(974);
    await expectAt(clients.locator('.dynamic-title'), 974, 100);
    await expect(clients.locator('.dynamic-title__display')).toHaveCSS('font-size', '48px');
    await expectAt(clients.locator('li').first(), 978, 188);
    await expect(clients.locator('.about-panel__list')).toHaveCSS('font-size', '24px');

    const branding = page.locator('.about-panel__branding');
    await expectAt(branding.locator('.dynamic-title'), 1495, 100);
    await expectAt(branding.locator('li').first(), 1495, 188);

    // "Estudos / Trabalhos" em duas linhas, em degrau.
    const titles = page.locator('.about-panel__trajectory .dynamic-title');
    await expectAt(titles.nth(0), 1486, 405);
    await expectAt(titles.nth(1), 1551, 457);
    const jobs = page.locator('.about-panel__jobs');
    await expectAt(jobs.locator('li').first(), 1495, 561);
    await expect(jobs).toHaveCSS('font-size', '24px');
    await expect(jobs.locator('.about-panel__job-title').first()).toHaveCSS('font-weight', '700');

    const footer = page.locator('.about-panel__footer');
    await expectAt(footer.locator('> *').first(), 37, 1015);
    await expect(footer).toHaveCSS('font-size', '28px');

    await expect(page.locator('.about-panel__rule')).toHaveCount(0);
  });

  // #359: a lista de Clientes não passa por baixo do rodapé. O SSR liga a classe de duas
  // colunas acima de N (`@lib/about-clients`, provado em `tests/unit/about-clients.test.ts`); o
  // banco dos E2E tem 23 clientes, então o caso N+1 acrescenta um item e a classe no DOM.
  for (const path of ['/about', '/en/about']) {
    test(`Clientes em uma coluna com 23 e em duas com N+1, sem cruzar o rodapé (${path})`, async ({
      page,
    }) => {
      await page.goto(path);
      await page.evaluate(() => document.fonts.ready);
      const clients = page.locator('.about-panel__clients');
      const items = clients.locator('li');
      const footerTop = async () =>
        (await page.locator('.about-panel__footer > *').first().boundingBox())?.y ?? 0;
      const layout = () =>
        items.evaluateAll((lis) => {
          const boxes = lis.map((li) => li.getBoundingClientRect());
          return {
            columns: new Set(boxes.map((box) => Math.round(box.x))).size,
            bottom: Math.max(...boxes.map((box) => box.bottom)),
          };
        });

      await expect(items).toHaveCount(23);
      await expect(clients).not.toHaveClass(/about-panel__clients--two-columns/);
      const oneColumn = await layout();
      expect(oneColumn.columns).toBe(1);
      // A folga de ~24 px da decisão do dono.
      expect(oneColumn.bottom).toBeLessThanOrEqual((await footerTop()) - 20);

      await clients.evaluate((element) => {
        // Clone de um item do SSR, para levar o atributo de escopo do CSS do Astro.
        const list = element.querySelector('ul');
        const extra = list?.lastElementChild?.cloneNode() as HTMLElement | undefined;
        if (!list || !extra) {
          throw new Error('lista de Clientes vazia');
        }
        extra.textContent = 'Casa de Biscoitos Mineiros Extra, Brasil';
        list.append(extra);
        element.classList.add('about-panel__clients--two-columns');
      });
      await expect(items).toHaveCount(24);
      const twoColumns = await layout();
      expect(twoColumns.columns).toBe(2);
      expect(twoColumns.bottom).toBeLessThan(await footerTop());
      // As duas colunas ficam na largura da coluna de Clientes (até antes de Branding, x 1495).
      const listBox = await clients.locator('ul').boundingBox();
      expect((listBox?.x ?? 0) + (listBox?.width ?? 0)).toBeLessThanOrEqual(1435 + TOLERANCE);
    });
  }

  test('com o menu aberto, o conteúdo fica desfocado', async ({ page }) => {
    await page.goto('/about');
    const panel = page.locator('.about-panel');
    await expect(panel).toHaveCSS('filter', 'none');

    await page.locator('#nav-trigger').click();
    await expect(page.locator('#nav-trigger')).toHaveAttribute('aria-expanded', 'true');
    await expect(panel).toHaveCSS('filter', /blur\(/);

    await page.keyboard.press('Escape');
    await expect(panel).toHaveCSS('filter', 'none');
  });
});
