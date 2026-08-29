import { expect, test } from '@playwright/test';

test.describe('Layout background color per route', () => {
  /**
   * O bug real encontrado nesta tarefa: o token `$color-bg-pink` e o bloco
   * `&.bg-pink` no `Layout.astro` existiam, mas `about.astro` nunca declarava
   * `bgColor="pink"`, então caía no default `'light'`. Lint, typecheck e
   * build passam limpos nesse estado — nenhum acusa "você esqueceu de usar a
   * funcionalidade que acabou de criar". Só observar a classe/cor
   * efetivamente renderizada pega isso.
   */
  test('About page should render with the pink background', async ({ page }) => {
    await page.goto('/about');

    await expect(page.locator('body')).toHaveClass(/bg-pink/);
    await expect(page.locator('body')).toHaveAttribute('data-bg-color', 'pink');
    await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(255, 198, 248)');
  });

  test('Home page should keep the light background', async ({ page }) => {
    await page.goto('/');

    await expect(page.locator('body')).toHaveClass(/bg-light/);
  });

  test('Contact page should keep the dark background', async ({ page }) => {
    await page.goto('/contato');

    await expect(page.locator('body')).toHaveClass(/bg-dark/);
  });
});
