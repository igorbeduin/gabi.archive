import { expect, type Locator, type Page, test } from './fixtures/test';

/**
 * Etiqueta rosa de ano e título da grade do Acervo de cantos retos em qualquer largura (#700,
 * pedido da Gabi). Ela aparece no hover da foto e, sem mouse, no foco pelo teclado. Mede os quatro
 * cantos um a um (o atalho `border-radius` esconderia um canto só arredondado). O "x" rosa de
 * fechar do Lightbox fica fora: segue com o `$archive-label-radius` (8px).
 */

const ITEM = '[data-archive-set] .archive-item[data-archive-date$="."]';
const CORNERS = [
  'borderTopLeftRadius',
  'borderTopRightRadius',
  'borderBottomRightRadius',
  'borderBottomLeftRadius',
] as const;

function radii(el: Locator) {
  return el.evaluate(
    (node, corners) => {
      const style = getComputedStyle(node);
      return corners.map((corner) => style[corner]);
    },
    [...CORNERS]
  );
}

async function expectSquareVisibleTag(item: Locator) {
  const tag = item.locator('.archive-item__tooltip');
  await expect.poll(() => tag.evaluate((el) => getComputedStyle(el).opacity)).toBe('1');
  expect(await radii(tag)).toEqual(['0px', '0px', '0px', '0px']);
  await expect(tag).toHaveCSS('clip-path', 'none');
}

async function firstItem(page: Page) {
  await page.goto('/archive');
  const item = page.locator(ITEM).first();
  await expect(item).toBeVisible();
  return item;
}

for (const viewport of [
  { width: 1512, height: 982 },
  { width: 1280, height: 720 },
  { width: 390, height: 844 },
]) {
  test.describe(`Etiqueta rosa da grade em ${viewport.width} × ${viewport.height} (#700)`, () => {
    test.use({ viewport });

    test('no hover da foto, os quatro cantos da etiqueta são retos', async ({ page }) => {
      const item = await firstItem(page);
      await item.hover();
      await expectSquareVisibleTag(item);
    });

    test('no foco pelo teclado, os quatro cantos da etiqueta são retos', async ({ page }) => {
      const item = await firstItem(page);
      // Tab até a primeira peça da grade: o foco visível mostra a etiqueta sem mouse.
      await item.focus();
      await page.keyboard.press('Shift+Tab');
      await page.keyboard.press('Tab');
      await expect(item).toBeFocused();
      await expectSquareVisibleTag(item);
    });

    test('o "x" rosa do Lightbox continua arredondado (8px)', async ({ page }) => {
      const item = await firstItem(page);
      await item.focus();
      await page.keyboard.press('Enter');
      const close = page.locator('[data-archive-lightbox] [data-archive-lightbox-close]');
      await expect(close).toBeVisible();
      expect(await radii(close)).toEqual(['8px', '8px', '8px', '8px']);
    });
  });
}
