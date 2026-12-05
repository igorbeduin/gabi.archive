import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures/test';

/**
 * #710 — a inicial pixelada dos títulos do About me (C de Clientes, B de Branding, a de Estudos e a
 * de Trabalhos) com a mesma espessura e o mesmo espaçamento das iniciais do menu da Home e do menu
 * da flor (pedido da Gabi).
 *
 * Causa: os títulos do About são `<h2>` e a inicial herdava o `font-weight: 700` do navegador. A PF
 * Pixel Script só tem o peso 400, então o Chrome sintetizava o negrito: o traço engrossa para os
 * lados, parece uma borda, e a tinta avança sobre a letra seguinte (a caixa da letra não muda, o
 * que muda é o vão visível). Nos menus a inicial está em `<span>` com peso 400. Antes da correção,
 * em 1440 × 900 e em 390 × 844: peso 700 nas quatro iniciais do About e 400 nos dois menus.
 */

/** Espera a PF Pixel Script carregar, para a comparação ser com a fonte certa. */
async function pixelFontReady(page: Page): Promise<void> {
  await page.evaluate(() => document.fonts.ready);
  expect(await page.evaluate(() => document.fonts.check('400 1em "PF Pixel Script"'))).toBe(true);
}

/** Peso computado da inicial pixelada. */
async function pixelWeight(initial: Locator): Promise<string> {
  return initial.evaluate((el) => getComputedStyle(el).fontWeight);
}

for (const viewport of [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
]) {
  test(`#710 iniciais do About como as dos menus em ${viewport.width} × ${viewport.height}`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);

    await page.goto('/');
    await pixelFontReady(page);
    const homeWeight = await pixelWeight(
      page.locator('.collage__nav-link .halo-title__fill .dynamic-title__pixel').first()
    );

    await page.goto('/about');
    await pixelFontReady(page);
    const initials = page.locator('.about-panel__heading .dynamic-title__pixel');
    await expect(initials).toHaveCount(4);

    await page.locator('#nav-trigger').click();
    const drawerInitial = page
      .locator('.nav-drawer__link .halo-title__fill .dynamic-title__pixel')
      .first();
    await expect(drawerInitial).toBeVisible();
    const drawerWeight = await pixelWeight(drawerInitial);

    // O peso único da PF Pixel Script: acima dele, o navegador inventa o negrito.
    expect(homeWeight).toBe('400');
    expect(drawerWeight).toBe('400');
    for (const initial of await initials.all()) {
      const letter = await initial.textContent();
      expect(await pixelWeight(initial), `peso da inicial "${letter}"`).toBe(homeWeight);
    }
  });
}
