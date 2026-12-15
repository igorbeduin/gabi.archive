import { gotoAndSettle, settleRouterNavigation } from './fixtures/settle';
import { expect, test } from './fixtures/test';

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

  test('?debug=1 via View Transition keeps the router history usable', async ({ page }) => {
    await gotoAndSettle(page, '/about');
    // Marca que só sobrevive se não houver reload completo.
    await page.evaluate(() => {
      (window as unknown as { __noReload?: boolean }).__noReload = true;
    });

    // O ClientRouter intercepta cliques em <a> do documento. O `?debug=1` sai da URL no
    // `astro:page-load` da Home: a espera é por ele, não por tempo (#785).
    await settleRouterNavigation(page, () =>
      page.evaluate(() => {
        const a = document.createElement('a');
        a.href = '/?debug=1';
        document.body.append(a);
        a.click();
      })
    );

    await expect(page).toHaveURL(/\/$/);
    await expect(page.locator('#home-debug-toggle')).toBeVisible();
    await expect(page.locator('#home-container')).toHaveAttribute('data-debug-active', 'true');
    expect(
      await page.evaluate(() => (window as unknown as { __noReload?: boolean }).__noReload)
    ).toBe(true);
    // `replaceState` tem que manter o estado do router (index/scroll), senão
    // o "avançar" de volta para a Home é ignorado pelo ClientRouter.
    expect(await page.evaluate(() => typeof history.state?.index)).toBe('number');

    await settleRouterNavigation(page, () => page.goBack());
    await expect(page).toHaveURL(/\/about$/);
    await expect(page.locator('#home-container')).toHaveCount(0);

    await settleRouterNavigation(page, () => page.goForward());
    await expect(page).toHaveURL(/\/$/);
    await expect(page.locator('#home-debug-toggle')).toBeVisible();
  });
});
