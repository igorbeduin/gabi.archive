import { expect, test } from '@playwright/test';

/**
 * Bug A — flor + ReturnButton não podem piscar na Home.
 * Esconder via CSS/`data-path` no HTML inicial, sem esperar o script de hide.
 */
test.describe('Home chrome first paint (no JS flash)', () => {
  test('flower and return button are hidden on Home without client JS', async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();

    await page.goto('/', { waitUntil: 'domcontentloaded' });

    await expect(page.locator('body')).toHaveAttribute('data-path', '/');
    // Sem JS: classes `--hidden` não existem — a ocultação tem de vir do CSS.
    await expect(page.locator('.nav-menu-wrapper')).not.toHaveClass(/nav-menu-wrapper--hidden/);
    await expect(page.locator('#return-button')).not.toHaveClass(/return-button--hidden/);
    await expect(page.locator('.nav-menu-wrapper')).toHaveCSS('opacity', '0');
    await expect(page.locator('#return-button')).toHaveCSS('opacity', '0');

    await context.close();
  });

  test('flower and return button remain visible on non-Home without client JS', async ({
    browser,
  }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();

    await page.goto('/about', { waitUntil: 'domcontentloaded' });

    await expect(page.locator('.nav-menu-wrapper')).toHaveCSS('opacity', '1');
    await expect(page.locator('#return-button')).toHaveCSS('opacity', '1');

    await context.close();
  });
});

/**
 * Bug B — cliques reais no HomeNav devem navegar.
 * Peças da colagem rodam em play mode no stage; o footer fica fora do stage.
 */
test.describe('HomeNav link navigation', () => {
  test('clicking a footer nav link navigates (debug off)', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('gabi-debug', '0');
    });
    await page.goto('/');

    await expect(page.locator('[data-collage-controls]')).toHaveCount(0);
    await expect(page.locator('#home-collage-stage .collage-editable--interactive')).toHaveCount(7);
    await expect(page.locator('.collage__nav-editor')).not.toHaveClass(
      /collage-editable--interactive/
    );

    await page.locator('.collage__nav a[href="/about"]').click();
    await expect(page).toHaveURL(/\/about\/?$/);
  });

  test('clicking a footer nav link navigates even when debug HUD is on', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('gabi-debug', '1');
    });
    await page.goto('/');

    await expect(page.locator('#home-container')).toHaveAttribute('data-debug-active', 'true');
    await expect(page.locator('[data-collage-controls]')).toHaveCount(0);
    await expect(page.locator('.collage__nav-editor')).not.toHaveClass(/collage-editable--debug/);

    await page.locator('.collage__nav a[href="/archive"]').click();
    await expect(page).toHaveURL(/\/archive\/?$/);
  });
});
