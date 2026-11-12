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
