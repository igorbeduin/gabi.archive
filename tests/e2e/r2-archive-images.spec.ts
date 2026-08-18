import { expect, test } from '@playwright/test';

test.describe('Cloudflare R2 Archive Images & Admin Integration', () => {
  test('archive images should load successfully from Cloudflare R2 without broken icons', async ({
    page,
  }) => {
    // Rastreia requisições e respostas de imagens
    const imageResponses: { url: string; status: number }[] = [];
    page.on('response', (res) => {
      const url = res.url();
      if (url.includes('.r2.dev/archive/') || url.includes('/images/archive/')) {
        imageResponses.push({ url, status: res.status() });
      }
    });

    await page.goto('/archive');

    const items = page.locator('[data-archive-set] [data-archive-item]');
    await expect(items.first()).toBeVisible();

    // Verifica que temos peças renderizadas
    const count = await items.count();
    expect(count).toBeGreaterThan(10);

    // Verifica que as primeiras imagens usam URLs do Cloudflare R2
    const firstImg = items.first().locator('img.responsive-image__img');
    await expect(firstImg).toBeVisible();

    const src = await firstImg.getAttribute('src');
    expect(src).toContain('.r2.dev/archive/');

    // Aguarda que as imagens no viewport carreguem e tenham dimensões naturais válidas (não quebradas)
    await page.waitForFunction(() => {
      const imgs = Array.from(
        document.querySelectorAll<HTMLImageElement>(
          '.archive-item:not([hidden]) img.responsive-image__img'
        )
      );
      const firstFew = imgs.slice(0, 4);
      return firstFew.length > 0 && firstFew.every((img) => img.complete && img.naturalWidth > 0);
    });

    // Confirma que nenhuma requisição de imagem ao R2 retornou 404 ou erro
    const failedImages = imageResponses.filter((r) => r.status >= 400);
    expect(failedImages).toHaveLength(0);
  });

  test('archive tooltip and lightbox should display image from R2 with valid dimensions', async ({
    page,
  }) => {
    await page.goto('/archive');

    const item = page.locator('[data-archive-set] [data-archive-item]').first();
    await expect(item).toBeVisible();

    // Hover no primeiro item exibe a tooltip com data e título
    await item.hover({ force: true });
    const tooltip = item.locator('.archive-item__tooltip');
    await expect(tooltip).toBeVisible();
    await expect(tooltip.locator('.archive-item__title')).toBeVisible();

    // Clique abre o lightbox com a imagem do R2
    await item.click({ force: true });
    const dialog = page.locator('[data-archive-lightbox]');
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveJSProperty('open', true);

    const lightboxImg = dialog.locator('[data-archive-lightbox-img]');
    await expect(lightboxImg).toBeVisible();

    const lightboxSrc = await lightboxImg.getAttribute('src');
    expect(lightboxSrc).toContain('.r2.dev/archive/');

    // Verifica que a imagem do modal carregou perfeitamente
    await expect
      .poll(async () => {
        return await lightboxImg.evaluate(
          (img: HTMLImageElement) => img.complete && img.naturalWidth > 0
        );
      })
      .toBe(true);

    // Fecha o modal
    const closeBtn = dialog.locator('[data-archive-lightbox-close]');
    await closeBtn.click();
    await expect(dialog).toHaveJSProperty('open', false);
  });

  test('admin interface should render with R2 connection badge', async ({ page }) => {
    await page.goto('/admin');

    const header = page.locator('.admin-archive__header');
    await expect(header).toBeVisible();

    // Badge de status do R2
    const r2Badge = page.locator('.admin-archive__badge--r2');
    await expect(r2Badge).toBeVisible();
    await expect(r2Badge).toContainText('R2 Conectado');

    // Grid com os cards dos itens
    const cards = page.locator('.admin-archive__card');
    await expect(cards.first()).toBeVisible();
    const count = await cards.count();
    expect(count).toBeGreaterThan(10);
  });
});
