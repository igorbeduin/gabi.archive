import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from './fixtures/test';

/**
 * Peça do Acervo com o nome contendo a etiqueta rosa (#792, WCAG 2.5.3). A etiqueta (`2025.` /
 * `<título>.`) aparece no hover, no foco pelo teclado e, no celular, no hover que o toque no menu
 * deixa preso na peça que fica sob o dedo depois da navegação no cliente. O nome era só
 * "Abrir <título>", sem o ano visível, e o axe acusava `label-content-name-mismatch`. A regra é
 * experimental no axe e roda sozinha, como no `a11y-anchors-label-in-name.spec.ts`.
 */

async function labelMismatches(page: Page) {
  const results = await new AxeBuilder({ page })
    .withRules(['label-content-name-mismatch'])
    .analyze();
  return results.violations.flatMap((v) => v.nodes.map((n) => n.html));
}

for (const { from, to } of [
  { from: '/about', to: '/archive' },
  { from: '/en/about', to: '/en/archive' },
]) {
  test(`${to}: sem label-content-name-mismatch depois de navegar pelo menu`, async ({
    page,
    isMobile,
  }) => {
    await page.goto(from);
    await page.locator('#nav-trigger').click();
    await expect(page.locator('#nav-drawer')).toHaveClass(/is-open/);
    // Perto da borda esquerda do item: com a coluna centrada do celular (#903), o meio dele cai no
    // vão entre as duas colunas do Acervo.
    await page
      .locator('#nav-drawer a[data-nav-href="/archive"]')
      .click({ position: { x: 10, y: 20 } });
    await page.waitForURL((url) => url.pathname === to);
    await expect(page.locator('[data-archive-set] [data-archive-item]').first()).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    if (isMobile) {
      // O estado do bug: o toque no menu deixa o hover preso na peça que fica sob o dedo, e a
      // etiqueta dela entra (transição de opacidade). O axe antes dela terminar não a vê.
      await expect
        .poll(
          () =>
            page.evaluate(() => {
              const tag = document.querySelector('.archive-item:hover .archive-item__tooltip');
              return tag ? getComputedStyle(tag).opacity : null;
            }),
          { message: 'nenhuma peça do Acervo ficou sob o toque no menu, com a etiqueta à mostra' }
        )
        .toBe('1');
    }

    expect(await labelMismatches(page)).toEqual([]);
  });

  test(`${to}: a peça em foco mostra a etiqueta, e o nome contém o texto dela`, async ({
    page,
  }) => {
    await page.goto(to);
    // Uma peça com ano: a etiqueta tem as duas linhas.
    const item = page.locator('[data-archive-set] [data-archive-item][data-archive-date$="."]');
    await expect(item.first()).toBeVisible();
    await item.first().focus();
    const tag = item.first().locator('.archive-item__tooltip');
    await expect.poll(() => tag.evaluate((el) => getComputedStyle(el).opacity)).toBe('1');

    const verb = to.startsWith('/en') ? 'Open' : 'Abrir';
    const date = (await item.first().getAttribute('data-archive-date')) ?? '';
    const title = (await item.first().getAttribute('data-archive-title')) ?? '';
    await expect(item.first()).toHaveAccessibleName(`${verb} ${date} ${title}`);
    // A etiqueta não é mais a descrição: o leitor de tela não lê o título duas vezes.
    await expect(item.first()).toHaveAccessibleDescription('');
    expect(await labelMismatches(page)).toEqual([]);
  });
}
