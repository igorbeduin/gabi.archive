import { DEFAULT_R2_MEDIA_BASE } from '@gabi/catalog';
import { expect, R2_PUBLIC, serveR2Locally, test } from './fixtures/test';

// Os E2E do site não dependem do R2 (#191): com o bucket fora do ar ou lento, a mídia vem dos
// arquivos locais do `fixtures/test.ts`. Os testes provam o `test` que toda spec usa, a queda e o
// atraso do bucket, e que os `@r2-media` continuam no R2 real.

/** Uma peça das Colagens no bucket (266×257 no R2; a fixture local é 8×8). */
const PIECE = `${DEFAULT_R2_MEDIA_BASE}/colagens/colagem-05.png`;
const FIXTURE_WIDTH = 8;

/** Largura natural de uma imagem carregada pela página (pela rota do contexto, como as do site). */
async function naturalWidth(page: import('@playwright/test').Page, src: string): Promise<number> {
  return page.evaluate(
    (url) =>
      new Promise<number>((resolve) => {
        const img = new Image();
        img.onload = () => resolve(img.naturalWidth);
        img.onerror = () => resolve(-1);
        img.src = url;
      }),
    src
  );
}

test.describe('E2E sem depender do bucket de mídia (#191)', () => {
  test('o test de toda spec responde a mídia do bucket com o arquivo local', async ({ page }) => {
    await page.goto('/colagens');
    expect(await naturalWidth(page, PIECE)).toBe(FIXTURE_WIDTH);
  });

  test('nos @r2-media, a mídia vem do R2 real', { tag: '@r2-media' }, async ({ page }) => {
    await page.goto('/colagens');
    expect(await naturalWidth(page, PIECE)).toBeGreaterThan(FIXTURE_WIDTH);
  });

  test('com o bucket fora do ar, /colagens carrega com a mídia local', async ({
    browser,
    baseURL,
    isMobile,
  }) => {
    const context = await browser.newContext({ locale: 'pt-BR', baseURL });
    const reached: string[] = [];
    // Queda simulada: tudo que for para o bucket é abortado…
    await context.route(R2_PUBLIC, (route) => {
      reached.push(route.request().url());
      return route.abort('internetdisconnected');
    });
    // …e a resposta local, registrada depois, tem precedência (como no `test` de toda spec).
    await serveR2Locally(context);
    const page = await context.newPage();
    await page.goto('/colagens', { timeout: 15_000 });
    // No celular retrato (#105), as peças começam na bandeja retrô (`.colagens__dock`);
    // no desktop, a primeira peça da prancheta já abre visível com `loading="eager"`.
    if (isMobile) {
      const dockImg = page.locator('.colagens__dock img').first();
      await expect(dockImg).toBeVisible();
      await expect
        .poll(() => dockImg.evaluate((img) => (img as HTMLImageElement).naturalWidth))
        .toBeGreaterThan(0);
    } else {
      const eager = page.locator('.colagens__board img[loading="eager"]');
      await expect(eager.first()).toBeVisible();
      expect(
        await eager.evaluateAll((imgs) =>
          imgs.every((img) => (img as HTMLImageElement).naturalWidth > 0)
        )
      ).toBe(true);
    }
    expect(reached).toEqual([]);
    await context.close();
  });

  test('controle: sem a mídia local, o bucket lento segura o load', async ({
    browser,
    baseURL,
  }) => {
    const context = await browser.newContext({ locale: 'pt-BR', baseURL });
    await context.route(R2_PUBLIC, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 60_000));
      await route.abort().catch(() => {});
    });
    const page = await context.newPage();
    await expect(page.goto('/colagens', { timeout: 5_000 })).rejects.toThrow(/Timeout/);
    // Sem rota pendurada depois do teste.
    await context.unrouteAll({ behavior: 'ignoreErrors' });
    await context.close();
  });
});
