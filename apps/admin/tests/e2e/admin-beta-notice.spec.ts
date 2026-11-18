import { expect, test } from '@playwright/test';
import { mockCatalogApi } from './fixtures/catalog-mock';

/**
 * #517 — a faixa do admin beta fica no topo, no fluxo, e não empurra a barra do pé para fora da
 * tela. O E2E roda em `localhost`, onde a faixa nunca aparece: aqui ela é mostrada à mão, como o
 * script faz no host de beta (`applyBetaNotice`).
 */
test.beforeEach(async ({ page }) => {
  await mockCatalogApi(page);
  await page.route('**/api/metrics-link', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: '{"url":null}' })
  );
});

test('no local a faixa não aparece', async ({ page }) => {
  await page.goto('/admin/trabalhos');
  await expect(page.locator('[data-beta-notice]')).toBeHidden();
});

for (const path of ['/admin', '/admin/trabalhos']) {
  test(`${path}: com a faixa, a barra do pé continua dentro da tela e nada fica por baixo dela`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(path);
    const statusbar = page.locator('.board__statusbar').first();
    await expect(statusbar).toBeVisible();

    await page.evaluate(() => {
      (document.querySelector('[data-beta-notice]') as HTMLElement).hidden = false;
    });
    const notice = page.locator('[data-beta-notice]');
    await expect(notice).toBeVisible();
    await expect(notice).toHaveText('Admin beta: as mudanças valem para o site oficial.');

    const box = await statusbar.boundingBox();
    expect(box).not.toBeNull();
    expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(900 + 0.5);
    // Sem a segunda rolagem por fora: a página inteira cabe na janela.
    const overflow = await page.evaluate(
      () => document.documentElement.scrollHeight - window.innerHeight
    );
    expect(overflow).toBeLessThanOrEqual(0);
    // A faixa não cobre o menu nem o quadro: ela fica acima dos dois.
    const noticeBox = await notice.boundingBox();
    const menuBox = await page.locator('.admin-nav').first().boundingBox();
    expect((noticeBox?.y ?? 0) + (noticeBox?.height ?? 0)).toBeLessThanOrEqual(
      (menuBox?.y ?? 0) + 0.5
    );
  });
}
