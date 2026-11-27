import type { Page } from '@playwright/test';
import { settleHome } from './fixtures/settle';
import { expect, test } from './fixtures/test';

/**
 * Prioridade das imagens que viram LCP na Home (#599). A Home de `/` e a de `/en` são a mesma
 * composição; o que muda é o LCP que o navegador elege, porque no celular os candidatos têm áreas
 * parecidas (o poster da flor, o chaveiro e o texto da dica) e a ordem das pinturas decide. No
 * desktop o LCP é o retrato central. Por isso as três imagens saem com carregamento eager e
 * `fetchpriority="high"`, e só elas: prioridade alta em imagens demais anula o efeito.
 */

/** Imagens da Home com prioridade alta: retrato (desktop), flor e chaveiro (celular). */
const HIGH_PRIORITY_IMAGES = [
  '[data-home-center-portrait]',
  '[data-home-right-flower]',
  '[data-home-chaveiro]',
];

const HOME_PATHS = ['/', '/en'];

/** Um candidato a LCP, com os atributos do elemento no momento em que foi eleito. */
type LcpCandidate = {
  url: string;
  tag: string | null;
  fetchpriority: string | null;
  loading: string | null;
};

/** Liga, antes de a página carregar, um registro de todos os candidatos a LCP com os atributos. */
async function recordLcpCandidates(page: Page) {
  await page.addInitScript(() => {
    const w = window as Window & { __lcpCandidates?: LcpCandidate[] };
    w.__lcpCandidates = [];
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as LargestContentfulPaint[]) {
        const el = entry.element;
        w.__lcpCandidates?.push({
          url: entry.url ? new URL(entry.url).pathname : '',
          tag: el?.tagName ?? null,
          fetchpriority: el?.getAttribute('fetchpriority') ?? null,
          loading: el?.getAttribute('loading') ?? null,
        });
      }
    }).observe({ type: 'largest-contentful-paint', buffered: true });
  });
}

test.describe('LCP da Home com prioridade alta (#599)', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('gabi-debug', '0');
    });
  });

  for (const path of HOME_PATHS) {
    test(`em ${path}, só o retrato, a flor e o chaveiro saem eager com fetchpriority=high`, async ({
      page,
    }) => {
      test.skip(
        test.info().project.name !== 'chromium',
        'o HTML do servidor não depende do navegador'
      );
      await page.goto(path);
      await settleHome(page);

      // Os atributos vêm do SSR: o GifPlayback e os scripts da Home não os mexem.
      const high = await page
        .locator('img[fetchpriority="high"]')
        .evaluateAll((imgs) => imgs.map((img) => img.outerHTML.slice(0, 200)));
      expect(high, 'imagens com fetchpriority=high na página').toHaveLength(
        HIGH_PRIORITY_IMAGES.length
      );

      for (const selector of HIGH_PRIORITY_IMAGES) {
        const img = page.locator(`#home-container img${selector}`);
        await expect(img).toHaveCount(1);
        await expect(img, selector).toHaveAttribute('fetchpriority', 'high');
        await expect(img, selector).toHaveAttribute('loading', 'eager');
      }
    });
  }

  /**
   * Teste complementar: o LCP final (o último candidato, o que o Lighthouse reporta), se for uma
   * imagem, tem de ter prioridade alta e não ser `lazy`. Qual elemento o navegador elege depende da
   * ordem das pinturas, então este teste nem sempre falha sem a correção; a prova determinística é
   * o teste de atributo acima. Só o último candidato conta: os intermediários (o `PearlWordmark` ou
   * a `RightGifStar`, se pintarem antes) não são o LCP e não precisam de prioridade alta.
   *
   * Viewports: 412 × 823 é o celular do Lighthouse (LCP na flor, no chaveiro ou no texto da dica);
   * 800 × 900 é a escala intermediária da Home (~0,35, tablet), em que a flor vira LCP; 1350 × 940 é
   * o desktop do Lighthouse (LCP no retrato).
   */
  const viewports = [
    { width: 412, height: 823 },
    { width: 800, height: 900 },
    { width: 1350, height: 940 },
  ];

  for (const viewport of viewports) {
    for (const path of HOME_PATHS) {
      test(`em ${path} e ${viewport.width} × ${viewport.height}, o LCP final, se for imagem, tem prioridade alta`, async ({
        page,
      }) => {
        // Mesmo critério do teste de atributo, pelo nome do projeto. O `Mobile Chrome` fica de
        // propósito: com o DPR, o user agent e o `isMobile` do Pixel 5 (o `setViewportSize` só troca
        // o tamanho), o `srcset` e o layout são os de um celular. O Firefox e o WebKit ficam de fora
        // porque a API de LCP é do Chromium.
        test.skip(
          !['chromium', 'Mobile Chrome'].includes(test.info().project.name),
          'a API de LCP é do Chromium'
        );
        await page.setViewportSize(viewport);
        await recordLcpCandidates(page);
        await page.goto(path);
        await settleHome(page);

        const candidates = await page.evaluate(
          () => (window as Window & { __lcpCandidates?: LcpCandidate[] }).__lcpCandidates ?? []
        );
        expect(candidates.length, 'o navegador elegeu algum LCP').toBeGreaterThan(0);

        const lcp = candidates[candidates.length - 1];
        if (lcp?.tag === 'IMG') {
          expect(lcp.fetchpriority, `LCP ${lcp.url}`).toBe('high');
          expect(lcp.loading, `LCP ${lcp.url}`).not.toBe('lazy');
        }
      });
    }
  }
});
