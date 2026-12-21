import { expect, type Page, test } from './fixtures/test';

/**
 * Lightbox do Acervo com imagem principal, auxiliares e descrição (#417), com os dados do fixture
 * (`packages/catalog/db/archive.manifest.json`): `aleste-cartazinbloom` tem descrição PT/EN e duas
 * auxiliares; `aleste-cartazinbloom2-2026`, a descrição no limite de caracteres.
 */

const WITH_EXTRA = '[data-archive-set] [data-archive-src$="/archive/aleste-cartazinbloom"]';
const AT_LIMIT = '[data-archive-set] [data-archive-src$="/archive/aleste-cartazinbloom2-2026"]';

async function openPiece(page: Page, selector: string) {
  const item = page.locator(selector);
  await item.focus();
  await page.keyboard.press('Enter');
  const dialog = page.locator('[data-archive-lightbox]');
  await expect(dialog).toHaveJSProperty('open', true);
  return { item, dialog };
}

const box = (page: Page, selector: string) =>
  page.locator(selector).evaluate((el) => el.getBoundingClientRect().toJSON() as DOMRect);

test.describe('Lightbox com auxiliares e descrição (#417)', () => {
  test.use({ viewport: { width: 1920, height: 1080 } });

  test('coluna das imagens à esquerda, caixa rosa à direita, rola sem mover a fila', async ({
    page,
  }) => {
    await page.goto('/archive');
    const { item, dialog } = await openPiece(page, WITH_EXTRA);
    const title = (await item.getAttribute('data-archive-title')) ?? '';
    const alt = (await item.getAttribute('data-archive-alt')) ?? '';

    // Principal primeiro e as auxiliares na ordem do catálogo, com tamanho e alt = título.
    const column = dialog.locator('[data-archive-lightbox-images]');
    await expect(column.locator('img')).toHaveCount(3);
    await expect(dialog.locator('[data-archive-lightbox-img]')).toHaveAttribute(
      'src',
      /\/archive\/aleste-cartazinbloom\.png$/
    );
    const extras = dialog.locator('[data-archive-lightbox-extra-img]');
    await expect(extras.nth(0)).toHaveAttribute(
      'src',
      /\/archive\/aleste-cartazinbloom-aux-detalhe\.jpg$/
    );
    await expect(extras.nth(1)).toHaveAttribute(
      'src',
      /\/archive\/aleste-cartazinbloom-aux-parede\.png$/
    );
    for (const extra of await extras.all()) {
      await expect(extra).toHaveAttribute('loading', 'lazy');
      await expect(extra).toHaveAttribute('width', '1080');
      await expect(extra).toHaveAttribute('alt', alt);
    }
    // Só os derivados que existem: a primeira auxiliar só tem webp.
    await expect(dialog.locator('[data-archive-lightbox-extra] source')).toHaveCount(3);

    // Caixa rosa à direita da coluna, com data, título e a descrição em PT (quebra de linha mantida).
    const caption = dialog.locator('[data-archive-lightbox-caption]');
    await expect(dialog.locator('[data-archive-lightbox-date]')).toHaveText('2026.');
    await expect(dialog.locator('[data-archive-lightbox-title]')).toHaveText(title);
    const description = dialog.locator('[data-archive-lightbox-description]');
    await expect(description).toHaveText(
      'Cartaz para a exposição In Bloom.\nImpressão em risografia, duas cores.'
    );
    await expect(description).toHaveCSS('white-space', 'pre-line');
    await expect(caption).toHaveCSS('background-color', 'rgb(255, 198, 247)');
    // Mede depois da carga: o fixture serve um PNG quadrado, que muda a altura da peça.
    await expect
      .poll(() =>
        dialog
          .locator('[data-archive-lightbox-img]')
          .evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)
      )
      .toBe(true);
    const columnBox = await box(page, '[data-archive-lightbox-images]');
    const imgBox = await box(page, '[data-archive-lightbox-img]');
    const captionBox = await caption.evaluate((el) => el.getBoundingClientRect().toJSON());
    // Colada na coluna (a barra é a borda dela) e no topo da principal (#449).
    expect(Math.abs(captionBox.left - columnBox.right)).toBeLessThanOrEqual(1);
    expect(Math.abs(captionBox.top - imgBox.top)).toBeLessThanOrEqual(1);
    expect(captionBox.bottom).toBeLessThanOrEqual(1080);

    // Barra de rolagem rosa ao lado da peça (Chromium: `::-webkit-scrollbar`).
    const scrollbar = await column.evaluate((el) => ({
      width: getComputedStyle(el, '::-webkit-scrollbar').width,
      thumb: getComputedStyle(el, '::-webkit-scrollbar-thumb').backgroundColor,
      color: getComputedStyle(el).scrollbarColor,
    }));
    expect(scrollbar.width).toBe('17px');
    expect(scrollbar.thumb).toBe('rgb(255, 198, 247)');
    // O `scrollbar-color` não pode valer no Chromium: ele trocaria a barra desenhada.
    expect(scrollbar.color).toBe('auto');

    // A roda dentro do Lightbox rola a coluna e não move a fila do Acervo atrás.
    const galleryScroll = () => page.locator('#archive-gallery').evaluate((el) => el.scrollLeft);
    const before = await galleryScroll();
    await page.mouse.move(imgBox.left + imgBox.width / 2, 540);
    await page.mouse.wheel(0, 600);
    await expect.poll(() => column.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    expect(await galleryScroll()).toBe(before);

    // Teclado: a coluna é focável e rola com PageDown.
    await column.evaluate((el) => {
      el.scrollTop = 0;
    });
    await column.focus();
    await page.keyboard.press('PageDown');
    await expect.poll(() => column.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);

    // Escape fecha e devolve o foco à peça.
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveJSProperty('open', false);
    await expect(item).toBeFocused();
  });

  test('peça antiga abre só com a principal e a caixa sem descrição', async ({ page }) => {
    await page.goto('/archive');
    const old = page.locator('[data-archive-set] [data-archive-item]:not([data-archive-images])');
    await old.first().focus();
    await page.keyboard.press('Enter');
    const dialog = page.locator('[data-archive-lightbox]');
    await expect(dialog).toHaveJSProperty('open', true);
    await expect(dialog.locator('[data-archive-lightbox-images] img')).toHaveCount(1);
    await expect(dialog.locator('[data-archive-lightbox-description]')).toBeHidden();
    await expect(dialog.locator('[data-archive-lightbox-title]')).toBeVisible();

    // Abrir uma peça com auxiliares depois e voltar não deixa sobra da anterior.
    await page.keyboard.press('Escape');
    await openPiece(page, WITH_EXTRA);
    await page.keyboard.press('Escape');
    await old.first().focus();
    await page.keyboard.press('Enter');
    await expect(dialog.locator('[data-archive-lightbox-images] img')).toHaveCount(1);
  });

  test('página em inglês mostra a descrição em inglês', async ({ page }) => {
    await page.goto('/en/archive');
    const { dialog } = await openPiece(page, WITH_EXTRA);
    await expect(dialog.locator('[data-archive-lightbox-description]')).toHaveText(
      'Poster for the In Bloom exhibition.\nRisograph print, two colours.'
    );
    await expect(dialog.locator('[data-archive-lightbox-images]')).toHaveAttribute(
      'aria-label',
      'Images of the piece'
    );
  });
});

for (const viewport of [
  { width: 1920, height: 1080 },
  { width: 1366, height: 768 },
]) {
  test.describe(`descrição no limite em ${viewport.width} × ${viewport.height} (#417)`, () => {
    test.use({ viewport });

    // Desde a #449 a caixa começa no topo da peça e pode passar da altura dela,
    // mas cabe na tela sem rolar.
    test('a caixa cabe na tela, sem rolar dentro dela', async ({ page }) => {
      await page.goto('/archive');
      const { dialog } = await openPiece(page, AT_LIMIT);
      const description = dialog.locator('[data-archive-lightbox-description]');
      expect(((await description.textContent()) ?? '').length).toBe(1000);
      const caption = dialog.locator('[data-archive-lightbox-caption]');
      const captionBox = await box(page, '[data-archive-lightbox-caption]');
      expect(captionBox.top).toBeGreaterThanOrEqual(0);
      expect(captionBox.bottom).toBeLessThanOrEqual(viewport.height);
      const overflow = await caption.evaluate((el) => el.scrollHeight - el.clientHeight);
      expect(overflow).toBeLessThanOrEqual(1);
    });
  });
}

test.describe('celular (#417, #890)', () => {
  test.use({ viewport: { width: 320, height: 640 }, hasTouch: true });

  test('a faixa rosa fica no topo alinhada às imagens, sem rolagem horizontal e com alvo de 44 px no fechar', async ({
    page,
  }) => {
    await page.goto('/archive');
    const { dialog } = await openPiece(page, WITH_EXTRA);
    const media = await box(page, '[data-archive-lightbox-media]');
    const caption = await box(page, '[data-archive-lightbox-caption]');
    expect(caption.bottom).toBeLessThanOrEqual(media.top + 1);
    expect(Math.abs(caption.left - media.left)).toBeLessThanOrEqual(1);
    expect(Math.abs(caption.right - media.right)).toBeLessThanOrEqual(1);
    expect(media.bottom).toBeLessThanOrEqual(640);
    expect(media.right).toBeLessThanOrEqual(320);
    const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(scrollWidth).toBeLessThanOrEqual(320);
    const close = dialog.locator('[data-archive-lightbox-close]');
    await expect(close).toBeInViewport();
    const hit = await close.evaluate((el) => {
      const after = getComputedStyle(el, '::after');
      return {
        width: Number.parseFloat(after.width),
        height: Number.parseFloat(after.height),
      };
    });
    expect(hit.width).toBeGreaterThanOrEqual(44);
    expect(hit.height).toBeGreaterThanOrEqual(44);
  });
});
