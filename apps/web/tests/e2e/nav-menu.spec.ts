import { expect, test } from '@playwright/test';

const LIGHT_VARIANT = /nav-trigger--light/;
const HIDDEN_WRAPPER = /nav-menu-wrapper--hidden/;

test.describe('Nav Menu background awareness', () => {
  test('should apply the light variant on a dark background route', async ({ page }) => {
    await page.goto('/contato');

    await expect(page.locator('#nav-trigger')).toHaveClass(LIGHT_VARIANT);
  });

  test('should apply the light variant on the pink About background', async ({ page }) => {
    await page.goto('/about');

    await expect(page.locator('#nav-trigger')).toHaveClass(LIGHT_VARIANT);
  });

  test('should not apply the light variant on a light background route', async ({ page }) => {
    await page.goto('/archive');

    await expect(page.locator('#nav-trigger')).not.toHaveClass(LIGHT_VARIANT);
  });

  test('flower trigger has no halo outline', async ({ page }) => {
    await page.goto('/about');

    await expect(page.locator('#nav-trigger')).not.toHaveClass(/has-outlier/);
    const filter = await page
      .locator('.nav-trigger__icon')
      .evaluate((el) => getComputedStyle(el).filter);
    expect(filter).not.toMatch(/drop-shadow/i);
  });

  /**
   * O caso que realmente importa. O `NavMenu` é `transition:persist`ado: o
   * script dele roda uma única vez e não é reexecutado nas trocas de rota, então
   * a sincronização só acontece se estiver pendurada em `astro:page-load`.
   * Um teste que só fizesse carga direta passaria mesmo com essa ligação ausente.
   */
  test('should keep the persisted trigger in sync across client-side navigation', async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, 'drawer opens as a horizontal bar sized for desktop');
    await page.goto('/about');
    await expect(page.locator('#nav-trigger')).toHaveClass(LIGHT_VARIANT);

    await page.locator('#nav-trigger').click();
    await page.locator('.nav-drawer__link[href="/contato"]').click();

    await expect(page).toHaveURL(/\/contato/);
    await expect(page.locator('#nav-trigger')).toHaveClass(LIGHT_VARIANT);

    await page.locator('#nav-trigger').click();
    await page.locator('.nav-drawer__link[href="/archive"]').click();

    await expect(page).toHaveURL(/\/archive/);
    await expect(page.locator('#nav-trigger')).not.toHaveClass(LIGHT_VARIANT);

    await page.locator('#nav-trigger').click();
    await page.locator('.nav-drawer__link[href="/about"]').click();

    await expect(page).toHaveURL(/\/about/);
    await expect(page.locator('#nav-trigger')).toHaveClass(LIGHT_VARIANT);
  });
});

test.describe('Nav Menu visibility per route', () => {
  test('should be hidden on the Home route', async ({ page }) => {
    await page.goto('/');

    await expect(page.locator('.nav-menu-wrapper')).toHaveClass(HIDDEN_WRAPPER);
  });

  test('should be visible on non-Home routes', async ({ page }) => {
    await page.goto('/about');

    await expect(page.locator('.nav-menu-wrapper')).not.toHaveClass(HIDDEN_WRAPPER);
  });

  /**
   * Mesma classe de bug do ReturnButton: componente persistido, estado
   * derivado da rota, precisa resincronizar em toda navegação client-side —
   * inclusive fechando o drawer se ele estiver aberto ao chegar na Home.
   *
   * Monta histórico real (Home → About) e usa o ReturnButton (history.back)
   * para voltar — o item Home do drawer também levaria a `/`, mas o back
   * exercita o caminho que fecha o drawer no `astro:page-load`.
   */
  test('should sync visibility across client-side navigation and close an open drawer', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.locator('.collage__nav')).toBeVisible();

    await page.locator('.collage__nav a[href="/about"]').click();
    await expect(page).toHaveURL(/\/about\/?$/);
    await expect(page.locator('.nav-menu-wrapper')).not.toHaveClass(HIDDEN_WRAPPER);

    await page.locator('#nav-trigger').click();
    await expect(page.locator('#nav-drawer')).toHaveClass(/is-open/);

    await page.locator('#return-button').click();

    await expect(page).toHaveURL(/\/$/);
    await expect(page.locator('.nav-menu-wrapper')).toHaveClass(HIDDEN_WRAPPER);
    await expect(page.locator('#nav-drawer')).not.toHaveClass(/is-open/);
  });
});
