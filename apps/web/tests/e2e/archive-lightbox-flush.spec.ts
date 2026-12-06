import { expect, type Page, test } from './fixtures/test';

/**
 * Lightbox do Acervo com as imagens coladas (#717): entre a principal e as auxiliares (#417) não há
 * espaço, no computador e no celular. Usa `aleste-cartazinbloom` do fixture, com duas auxiliares.
 */

const WITH_EXTRA = '[data-archive-set] [data-archive-src$="/archive/aleste-cartazinbloom"]';

/** Distância entre a borda de baixo de cada imagem da coluna e a de cima da seguinte. */
async function gapsBetweenImages(page: Page) {
  const images = page.locator('[data-archive-lightbox-images] img');
  await expect(images).toHaveCount(3);
  // As auxiliares são preguiçosas: mede depois de todas carregadas, com a altura final.
  for (const img of await images.all()) {
    await img.scrollIntoViewIfNeeded();
    await expect
      .poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0))
      .toBe(true);
  }
  return images.evaluateAll((els) =>
    els.slice(1).map((el, i) => {
      const previous = els[i].getBoundingClientRect();
      return el.getBoundingClientRect().top - previous.bottom;
    })
  );
}

for (const viewport of [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
]) {
  test.describe(`imagens coladas em ${viewport.width} × ${viewport.height} (#717)`, () => {
    test.use({ viewport });

    test('sem espaço entre a principal e as auxiliares', async ({ page }) => {
      await page.goto('/archive');
      const item = page.locator(WITH_EXTRA);
      await item.focus();
      await page.keyboard.press('Enter');
      await expect(page.locator('[data-archive-lightbox]')).toHaveJSProperty('open', true);

      const gaps = await gapsBetweenImages(page);
      expect(gaps).toHaveLength(2);
      for (const gap of gaps) {
        expect(Math.abs(gap)).toBeLessThanOrEqual(0.5);
      }
    });
  });
}
