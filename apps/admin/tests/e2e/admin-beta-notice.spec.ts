import { expect, type Page, test } from '@playwright/test';
import { mockCatalogApi } from './fixtures/catalog-mock';
import { getOnly } from './fixtures/read-route';

/**
 * Zoom só de texto (#523). O Chromium não tem esse zoom; o do Firefox aumenta a fonte padrão (o
 * `em` das media queries) e toda fonte, inclusive os `16px` do `html` do admin. Aqui as duas coisas
 * são feitas à mão: a fonte padrão pelo CDP e a do `html` por uma folha injetada.
 */
async function emulateTextZoom(page: Page, factor: number): Promise<void> {
  const size = Math.round(16 * factor);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Page.enable');
  await cdp.send('Page.setFontSizes', { fontSizes: { standard: size } });
  await page.addStyleTag({ content: `html { font-size: ${size}px !important; }` });
}

/**
 * #517 — a faixa do admin beta fica no topo, no fluxo, e não empurra a barra do pé para fora da
 * tela. O E2E roda em `localhost`, onde a faixa nunca aparece: aqui ela é mostrada à mão, como o
 * script faz no host de beta (`applyBetaNotice`).
 */
test.beforeEach(async ({ page }) => {
  await mockCatalogApi(page);
  await page.route(
    '**/api/metrics-link',
    getOnly((route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: '{"url":null}' })
    )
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

// #523: com o zoom só de texto, entre ~769px e ~900px (o layout ainda é o do computador), a frase
// cortava em reticências. Agora ela quebra em duas linhas e a barra do pé continua na tela.
for (const factor of [2.4, 3]) {
  for (const width of [769, 900]) {
    test(`zoom só de texto de ${factor * 100}% em ${width}px: a frase aparece inteira e a barra do pé fica na tela`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/admin/trabalhos');
      const statusbar = page.locator('.board__statusbar').first();
      await expect(statusbar).toBeVisible();
      await emulateTextZoom(page, factor);

      await page.evaluate(() => {
        (document.querySelector('[data-beta-notice]') as HTMLElement).hidden = false;
      });
      const notice = page.locator('[data-beta-notice]');
      await expect(notice).toBeVisible();
      // O breakpoint de 25em do `dashboard.scss` foi medido com esta frase (~23em em negrito): se
      // ela mudar, a conta tem de ser refeita.
      await expect(notice).toHaveText('Admin beta: as mudanças valem para o site oficial.');

      // O retângulo do texto não é recortado pelo `overflow`: se ele passa da caixa da faixa, a
      // frase está cortada (reticências na largura ou linha escondida na altura).
      const fit = await notice.evaluate((element) => {
        const range = document.createRange();
        range.selectNodeContents(element);
        const text = range.getBoundingClientRect();
        const box = element.getBoundingClientRect();
        return {
          left: text.left - box.left,
          right: box.right - text.right,
          top: text.top - box.top,
          bottom: box.bottom - text.bottom,
        };
      });
      for (const [side, gap] of Object.entries(fit)) {
        expect(gap, `o texto passa da faixa (${side})`).toBeGreaterThanOrEqual(-0.5);
      }

      const box = await statusbar.boundingBox();
      expect(box).not.toBeNull();
      expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(900 + 0.5);
      // Sem a conferência de rolagem por fora dos casos sem zoom: com 300% o menu lateral sozinho
      // passa da janela no Firefox real (825px), e isso não é a conta da faixa.
      const noticeBox = await notice.boundingBox();
      const menuBox = await page.locator('.admin-nav').first().boundingBox();
      expect((noticeBox?.y ?? 0) + (noticeBox?.height ?? 0)).toBeLessThanOrEqual(
        (menuBox?.y ?? 0) + 0.5
      );
    });
  }
}
