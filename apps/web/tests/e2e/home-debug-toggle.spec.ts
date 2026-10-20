import { expect, test } from '@playwright/test';

/**
 * #44 — o botão Debug não aparece para visitantes no build de produção.
 * `/?debug=1` destrava (e liga) neste navegador; `/?debug=0` esconde de novo.
 */
test.describe('Home Debug toggle visibility', () => {
  test('is hidden for a visitor without debug preference', async ({ page }) => {
    await page.goto('/');

    await expect(page.locator('#home-container')).toHaveAttribute('data-debug-active', 'false');
    await expect(page.locator('#home-debug-toggle')).toBeHidden();
  });

  test('?debug=1 reveals the toggle, turns debug on and cleans the URL', async ({ page }) => {
    await page.goto('/?debug=1');

    await expect(page.locator('#home-debug-toggle')).toBeVisible();
    await expect(page.locator('#home-container')).toHaveAttribute('data-debug-active', 'true');
    await expect(page).toHaveURL(/\/$/);

    // Persiste: a próxima visita sem parâmetro mantém o botão.
    await page.goto('/');
    await expect(page.locator('#home-debug-toggle')).toBeVisible();
  });

  test('?debug=0 hides the toggle again', async ({ page }) => {
    await page.addInitScript(() => {
      if (!sessionStorage.getItem('seeded')) {
        localStorage.setItem('gabi-debug', '1');
        sessionStorage.setItem('seeded', '1');
      }
    });
    await page.goto('/?debug=0');

    await expect(page.locator('#home-debug-toggle')).toBeHidden();
    await expect(page.locator('#home-container')).toHaveAttribute('data-debug-active', 'false');
  });
});
