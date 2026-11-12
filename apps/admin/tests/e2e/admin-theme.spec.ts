import { expect, test } from '@playwright/test';
import { mockCatalogApi } from './fixtures/catalog-mock';

/**
 * #378 — base visual "Mesa de luz": toda tela do admin abre no tema claro, com o menu em três
 * grupos e o item da tela atual marcado (bold + `aria-current="page"`). E o Salvar com texto
 * escuro sobre o rosa (#372).
 */

const SCREENS = [
  { path: '/admin', nav: 'archive' },
  { path: '/admin/colagens', nav: 'colagens' },
  { path: '/admin/branding', nav: 'branding' },
  { path: '/admin/trabalhos', nav: 'trabalhos' },
  { path: '/admin/music', nav: 'music' },
  { path: '/admin/site', nav: 'site' },
  { path: '/admin/limpeza', nav: 'limpeza' },
];

const GROUPS: Record<string, string[]> = {
  Conteúdo: ['Acervo', 'Colagens', 'Branding', 'Trabalhos', 'Música'],
  Página: ['Sobre e contato'],
  Manutenção: ['Limpeza'],
};

test.beforeEach(async ({ page }) => {
  await mockCatalogApi(page);
  await page.route('**/api/metrics-link', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: '{"url":null}' })
  );
});

for (const screen of SCREENS) {
  test(`${screen.path} abre no tema claro com o menu em grupos`, async ({ page }) => {
    await page.goto(screen.path);

    const body = page.locator('body');
    await expect(body).not.toHaveClass(/bg-dark/);
    await expect(body).toHaveCSS('background-color', 'rgb(242, 242, 242)');
    await expect(body).toHaveCSS('color', 'rgb(26, 26, 26)');

    const nav = page.getByRole('navigation', { name: 'Painel' });
    for (const [group, items] of Object.entries(GROUPS)) {
      const list = nav.getByRole('list', { name: group });
      await expect(list).toBeVisible();
      await expect(list.getByRole('link')).toHaveText(items);
    }

    const current = nav.locator('[aria-current="page"]');
    await expect(current).toHaveCount(1);
    await expect(current).toHaveAttribute('data-nav', screen.nav);
    await expect(current).toHaveCSS('font-weight', '700');
  });
}

test('o Salvar tem texto escuro sobre o rosa da marca (#372)', async ({ page }) => {
  await page.goto('/admin');
  const save = page.locator('.board__btn--primary[data-action="save"]');
  await expect(save).toHaveCSS('background-color', 'rgb(232, 82, 138)');
  await expect(save).toHaveCSS('color', 'rgb(26, 26, 26)');
  const box = await save.boundingBox();
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
});

test('"Ver site" fica no pé do menu e abre em nova aba', async ({ page }) => {
  await page.goto('/admin');
  const site = page.locator('[data-admin-nav] [data-nav="public"]');
  await expect(site).toHaveAccessibleName('Ver site (abre em nova aba)');
  await expect(site).toHaveAttribute('target', '_blank');
  await expect(site).toHaveCSS('color', 'rgb(163, 19, 77)');
  await expect(site.locator('svg[aria-hidden="true"]')).toHaveCount(1);
});
