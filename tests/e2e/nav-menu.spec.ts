import { expect, test } from '@playwright/test';

const LIGHT_VARIANT = /nav-trigger--light/;
const HIDDEN_WRAPPER = /nav-menu-wrapper--hidden/;

test.describe('Nav Menu background awareness', () => {
  test('should apply the light variant on a dark background route', async ({ page }) => {
    await page.goto('/contato');

    await expect(page.locator('#nav-trigger')).toHaveClass(LIGHT_VARIANT);
  });

  test('should not apply the light variant on a light background route', async ({ page }) => {
    await page.goto('/about');

    await expect(page.locator('#nav-trigger')).not.toHaveClass(LIGHT_VARIANT);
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
    await expect(page.locator('#nav-trigger')).not.toHaveClass(LIGHT_VARIANT);

    await page.locator('#nav-trigger').click();
    await page.locator('.nav-drawer__link[href="/contato"]').click();

    await expect(page).toHaveURL(/\/contato/);
    await expect(page.locator('#nav-trigger')).toHaveClass(LIGHT_VARIANT);

    await page.locator('#nav-trigger').click();
    await page.locator('.nav-drawer__link[href="/archive"]').click();

    await expect(page).toHaveURL(/\/archive/);
    await expect(page.locator('#nav-trigger')).not.toHaveClass(LIGHT_VARIANT);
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
   * Nenhum link visível do produto leva à Home hoje (item 7.11: o rodapé da
   * Home não navega, e o próprio menu desaparece nela). O único `href="/"`
   * que existe é o `ReturnButton`, escondido em `/about` por
   * `pointer-events: none` — um clique real do mouse passaria direto por ele.
   * `dispatchEvent` dispara o evento sintético diretamente no nó, sem
   * hit-testing de coordenadas, o que ainda é capturado pelo listener de
   * `click` que o `ClientRouter` do Astro registra no `document`.
   */
  test('should sync visibility across client-side navigation and close an open drawer', async ({
    page,
  }) => {
    await page.goto('/about');
    await expect(page.locator('.nav-menu-wrapper')).not.toHaveClass(HIDDEN_WRAPPER);

    await page.locator('#nav-trigger').click();
    await expect(page.locator('#nav-drawer')).toHaveClass(/is-open/);

    await page.locator('#return-button').dispatchEvent('click');

    await expect(page).toHaveURL(/\/$/);
    await expect(page.locator('.nav-menu-wrapper')).toHaveClass(HIDDEN_WRAPPER);
    await expect(page.locator('#nav-drawer')).not.toHaveClass(/is-open/);
  });
});
