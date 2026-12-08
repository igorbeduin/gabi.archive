import type { Page } from '@playwright/test';
import { openHomeMenu } from './fixtures/settle';
import { expect, test } from './fixtures/test';

/**
 * Componentes persistidos do canto acompanham a rota já no swap, antes do `astro:page-load` (#704).
 * Mesma classe do "Nav Menu sincroniza no swap" (`nav-menu.spec.ts`): o `body` e a URL novos entram
 * no swap, mas o `astro:page-load` só sai depois de o Astro carregar e rodar os scripts da página
 * nova. Os testes seguram os módulos JS novos (os já carregados não voltam à rede) para o
 * `astro:page-load` não sair, e conferem o estado da rota nova.
 */

/** Conta os `astro:page-load` desde a carga. */
async function countPageLoads(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __pageLoads: number };
    w.__pageLoads = 0;
    document.addEventListener('astro:page-load', () => {
      w.__pageLoads += 1;
    });
  });
}

const pageLoads = (page: Page) =>
  page.evaluate(() => (window as unknown as { __pageLoads: number }).__pageLoads);

/** Daqui em diante, todo módulo JS novo fica pendurado até o fim do teste. */
const holdNewModules = (page: Page) => page.route('**/_astro/**/*.js', () => undefined);

test.describe('Persistidos sincronizam no swap, antes do page-load (#704)', () => {
  test.afterEach(async ({ page }) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });

  test('o seletor de idioma aponta para a página nova, não para a anterior', async ({ page }) => {
    await countPageLoads(page);
    await page.goto('/about');
    const english = page.locator('[data-locale-switch] [data-locale-option="en"]');
    await expect(english).toHaveAttribute('href', '/en/about');

    await page.locator('#nav-trigger').click();
    const drawer = page.locator('#nav-drawer');
    await expect.poll(() => drawer.evaluate((el) => getComputedStyle(el).opacity)).toBe('1');
    const before = await pageLoads(page);
    await holdNewModules(page);

    await page.locator('.nav-drawer__link[href="/archive"]').click();
    await expect(page.locator('body')).toHaveAttribute('data-nav-current', '/archive');

    await expect(english).toHaveAttribute('href', '/en/archive');
    // O cenário vale: o `astro:page-load` da rota nova ainda não saiu.
    expect(await pageLoads(page)).toBe(before);
  });

  test('o "voltar" aparece ao sair da Home, sem esperar os scripts da página nova', async ({
    page,
  }) => {
    await countPageLoads(page);
    await page.goto('/');
    // O menu aparece no estado "menu", depois de um gesto (#705).
    await openHomeMenu(page);
    const back = page.locator('#return-button');
    await expect(back).toHaveClass(/return-button--hidden/);
    await expect(page.locator('.collage__nav a[href="/archive"]')).toBeVisible();
    const before = await pageLoads(page);
    await holdNewModules(page);

    await page.locator('.collage__nav a[href="/archive"]').click();
    await expect(page.locator('body')).toHaveAttribute('data-nav-current', '/archive');

    await expect(back).not.toHaveClass(/return-button--hidden/);
    await expect(back).toBeVisible();
    expect(await pageLoads(page)).toBe(before);
  });
});
