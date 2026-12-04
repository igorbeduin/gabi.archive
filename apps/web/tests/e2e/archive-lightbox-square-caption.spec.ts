import { expect, type Page, test } from './fixtures/test';

/**
 * Guarda da caixa rosa da descrição no Lightbox do Acervo: cantos retos em qualquer largura (reta
 * desde a #449; a #700 endireitou a etiqueta da grade, em `archive-label-square.spec.ts`).
 * Mede os quatro cantos um a um (o atalho `border-radius` esconderia um canto só arredondado) na
 * caixa e na descrição, que no desktop vai até a borda direita e o pé da caixa (#483).
 */

const PIECE = '[data-archive-set] [data-archive-src$="/archive/aleste-cartazinbloom"]';
const CORNERS = [
  'borderTopLeftRadius',
  'borderTopRightRadius',
  'borderBottomRightRadius',
  'borderBottomLeftRadius',
] as const;

async function openWithDescription(page: Page) {
  await page.goto('/archive');
  const found = await page.evaluate((selector) => {
    const item = document.querySelector<HTMLElement>(selector);
    if (!item) {
      return false;
    }
    item.dataset.archiveDescription = 'Descrição da peça.\nCom mais de uma linha.';
    return true;
  }, PIECE);
  expect(found).toBe(true);
  await page.locator(PIECE).first().focus();
  await page.keyboard.press('Enter');
  const dialog = page.locator('[data-archive-lightbox]');
  await expect(dialog).toHaveJSProperty('open', true);
  const caption = dialog.locator('[data-archive-lightbox-caption]');
  const description = dialog.locator('[data-archive-lightbox-description]');
  await expect(description).toHaveText(/Descrição da peça/);
  await caption.scrollIntoViewIfNeeded();
  await expect(caption).toBeInViewport();
  return { caption, description };
}

for (const viewport of [
  { width: 1512, height: 982 },
  { width: 1280, height: 720 },
  { width: 390, height: 844 },
]) {
  test.describe(`Caixa rosa do Lightbox em ${viewport.width} × ${viewport.height} (#700)`, () => {
    test.use({ viewport });

    test('os quatro cantos da caixa e da descrição são retos', async ({ page }) => {
      const { caption, description } = await openWithDescription(page);
      for (const el of [caption, description]) {
        const radii = await el.evaluate(
          (node, corners) => {
            const style = getComputedStyle(node);
            return corners.map((corner) => style[corner]);
          },
          [...CORNERS]
        );
        expect(radii).toEqual(['0px', '0px', '0px', '0px']);
      }
      // Nem recorte arredondando a caixa por outro caminho.
      await expect(caption).toHaveCSS('clip-path', 'none');
    });
  });
}
