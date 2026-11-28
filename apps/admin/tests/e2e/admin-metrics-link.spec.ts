import { expect, type Page, test } from '@playwright/test';
import { mockCatalogApi } from './fixtures/catalog-mock';
import { getOnly } from './fixtures/read-route';

/**
 * #162 — item "Métricas" do menu: aparece só com a METRICS_URL configurada (que a Function
 * `/api/metrics-link` devolve), aponta para ela e abre em nova aba sem `opener` nem `referrer`.
 * Em `astro dev` não há Functions: a rota é simulada com o que a Function responderia.
 */

const GRAFANA = 'https://gabi.grafana.net/d/gabi-archive/gabi-archive';

async function mockMetricsLink(page: Page, url: string | null): Promise<void> {
  await page.route(
    '**/api/metrics-link',
    getOnly((route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ url }) })
    )
  );
}

test.beforeEach(async ({ page }) => {
  await mockCatalogApi(page);
});

test('com METRICS_URL: o item "Métricas" aparece e abre o painel em nova aba', async ({ page }) => {
  await mockMetricsLink(page, GRAFANA);
  await page.goto('/admin');
  const link = page.getByRole('navigation', { name: 'Painel' }).getByRole('link', {
    name: /^Métricas/,
  });
  await expect(link).toBeVisible();
  // O `hidden` sai do `<li>` (#403): a lista ganha o item.
  await expect(page.getByRole('list', { name: 'Manutenção' }).getByRole('listitem')).toHaveCount(2);
  await expect(link).toHaveAttribute('href', GRAFANA);
  await expect(link).toHaveAttribute('target', '_blank');
  await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
});

test('sem METRICS_URL: nenhum item "Métricas"', async ({ page }) => {
  await mockMetricsLink(page, null);
  await page.goto('/admin');
  // A marca diz que a decisão foi tomada: a ausência não é só "ainda não chegou".
  await expect(page.locator('[data-metrics-link]')).toHaveAttribute('data-ready', 'true');
  await expect(page.getByRole('link', { name: /^Métricas/ })).toHaveCount(0);
  await expect(page.locator('[data-metrics-link]')).toBeHidden();
  // `hidden` no `<li>`, não só no link: um item vazio contaria na lista (#403).
  await expect(page.locator('li:has(> [data-metrics-link])')).toHaveAttribute('hidden', '');
  await expect(page.getByRole('list', { name: 'Manutenção' }).getByRole('listitem')).toHaveCount(1);
});

test('URL fora da allowlist não vira item, mesmo vinda da rota', async ({ page }) => {
  await mockMetricsLink(page, 'https://evil.example/d/x');
  await page.goto('/admin');
  await expect(page.locator('[data-metrics-link]')).toHaveAttribute('data-ready', 'true');
  await expect(page.getByRole('link', { name: /^Métricas/ })).toHaveCount(0);
});
