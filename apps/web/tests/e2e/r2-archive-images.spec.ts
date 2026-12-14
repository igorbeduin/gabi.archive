import type { Page } from '@playwright/test';
import { archiveKeys, fetchLiveArchive, LIVE_ARCHIVE_PATH } from './fixtures/live-archive.mjs';
import { expect, R2_MEDIA_HOST, test } from './fixtures/test';

/**
 * Acervo com a mídia real do R2. A página baixa as imagens do bucket, então as peças dela têm de ser
 * as que existem lá: o servidor do fixture serve o `archive.manifest.json` real enquanto esta spec o
 * liga (`live-archive.mjs`, #821). Com as chaves do fixture do git, os testes esperavam imagens que a
 * curadoria da Gabi já tinha tirado do bucket e caíam no timeout. A troca é do servidor inteiro; por
 * isso ela é o projeto `r2-archive` do `playwright.config.ts`, em série e depois de todos os outros
 * (`teardown` do `archive-video`).
 */
test.describe.configure({ mode: 'default' });

async function setLiveArchive(on: boolean): Promise<void> {
  const res = await fetch(`http://localhost:4399${LIVE_ARCHIVE_PATH}${on ? '?on=1' : ''}`);
  expect(res.status, `Acervo real no fixture: ${await res.text()}`).toBe(204);
}

test.beforeEach(async () => {
  await setLiveArchive(true);
});

test.afterEach(async () => {
  await setLiveArchive(false);
});

/**
 * As chaves das peças na página, pelo `data-archive-src` (a URL sem a extensão), em ordem alfabética:
 * a página as divide em duas fileiras, então a ordem do DOM não é a do manifesto.
 */
function renderedKeys(page: Page): Promise<string[]> {
  return page
    .locator('[data-archive-set] [data-archive-item]')
    .evaluateAll((els) =>
      els.map((el) =>
        decodeURIComponent(new URL(el.getAttribute('data-archive-src') ?? '').pathname.slice(1))
      )
    )
    .then((keys) => keys.sort());
}

test.describe('Cloudflare R2 Archive Images & Admin Integration', { tag: '@r2-media' }, () => {
  test('a página mostra as peças do manifesto real do bucket, não as do fixture (#821)', async ({
    page,
  }) => {
    const live = archiveKeys(await fetchLiveArchive());
    await page.goto('/archive');
    await expect(page.locator('[data-archive-set] [data-archive-item]').first()).toBeVisible();
    // Se a página voltar a ler as chaves do fixture do git, elas não batem com as do bucket.
    expect(await renderedKeys(page)).toEqual([...live].sort());
  });

  test('archive images should load successfully from Cloudflare R2 without broken icons', async ({
    page,
  }) => {
    // Rastreia requisições e respostas de imagens
    const imageResponses: { url: string; status: number }[] = [];
    page.on('response', (res) => {
      const url = res.url();
      if (url.includes(`${R2_MEDIA_HOST}/archive/`) || url.includes('/images/archive/')) {
        imageResponses.push({ url, status: res.status() });
      }
    });

    await page.goto('/archive');

    const items = page.locator('[data-archive-set] [data-archive-item]');
    await expect(items.first()).toBeVisible();

    // Todas as peças do manifesto que a página recebeu (o real; o número muda com a curadoria).
    const served = await fetch('http://localhost:4399/catalogs/archive.manifest.json');
    const count = await items.count();
    expect(count).toBe(archiveKeys(await served.json()).length);
    await expect(page.getByText('Animal Locomotion')).toHaveCount(0);
    const titles = await items.evaluateAll((els) =>
      els.map((el) => el.getAttribute('data-archive-title') || '')
    );
    expect(titles.some((title) => title.startsWith('ph-'))).toBe(false);

    // Verifica que as primeiras imagens usam URLs do Cloudflare R2
    const firstImg = items.first().locator('img.responsive-image__img');
    await expect(firstImg).toBeVisible();

    const src = await firstImg.getAttribute('src');
    expect(src).toContain(`${R2_MEDIA_HOST}/archive/`);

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
    await item.hover();
    const tooltip = item.locator('.archive-item__tooltip');
    await expect(tooltip).toBeVisible();
    await expect(tooltip.locator('.archive-item__title')).toBeVisible();

    // Clique abre o lightbox com a imagem do R2
    await item.click();
    const dialog = page.locator('[data-archive-lightbox]');
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveJSProperty('open', true);

    const lightboxImg = dialog.locator('[data-archive-lightbox-img]');
    const lightboxSrc = await lightboxImg.getAttribute('src');
    expect(lightboxSrc).toContain(`${R2_MEDIA_HOST}/archive/`);

    // A imagem vem do R2 real, e o download não tem prazo (#650). A espera é por estado, no prazo do
    // teste: a imagem do modal carregada, sem quebrar (antes era um `expect.poll`, que dava 5 s à
    // rede). O `toBeVisible`, com o prazo curto do expect, mede só o lightbox: o `<img>` já tem as
    // dimensões do banco antes de a imagem chegar.
    await test.step('espera a imagem do lightbox terminar de baixar do R2', async () => {
      await page.waitForFunction(() => {
        const img = document.querySelector('[data-archive-lightbox] [data-archive-lightbox-img]');
        return (
          img instanceof HTMLImageElement &&
          img.currentSrc !== '' &&
          img.complete &&
          img.naturalWidth > 0
        );
      });
    });
    await expect(lightboxImg).toBeVisible();

    // Fecha o modal
    const closeBtn = dialog.locator('[data-archive-lightbox-close]');
    await closeBtn.click();
    await expect(dialog).toHaveJSProperty('open', false);
  });
});
