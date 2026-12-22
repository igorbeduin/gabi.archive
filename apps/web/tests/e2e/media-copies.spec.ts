import type { Page } from '@playwright/test';
import { COPY_URL, COPY_WIDTHS, copyKey, MEDIA_COPIES_PATH } from './fixtures/media-copies.mjs';
import { expect, R2_PUBLIC, test } from './fixtures/test';

/**
 * Cópias menores do Acervo e das colagens (#696): o navegador escolhe a cópia na fila e nas
 * bandejas, e o Lightbox, a prancheta e a exportação ficam com o original.
 *
 * O fixture do git não tem cópias (as chaves não existem no R2): o servidor do fixture as põe nos
 * manifestos enquanto esta spec as liga (`media-copies.mjs`). A troca é do servidor inteiro; por isso
 * ela é o projeto `media-copies` do `playwright.config.ts`, em série e antes de todos os outros.
 */
test.describe.configure({ mode: 'default' });

async function setCopies(on: boolean): Promise<void> {
  const res = await fetch(`http://localhost:4399${MEDIA_COPIES_PATH}${on ? '?on=1' : ''}`);
  expect(res.status, 'cópias no fixture').toBe(204);
}

test.beforeEach(async () => {
  await setCopies(true);
});

test.afterEach(async () => {
  await setCopies(false);
});

const FIRST_PIECE = 'projetopessoal-camisetacavalo';

/** A primeira peça do Acervo, de 1080 × 1350 no arquivo. */
const firstImage = (page: Page) => page.locator('.archive-gallery__row--top img').first();
const currentSrc = (page: Page, selector: string) =>
  page
    .locator(selector)
    .first()
    .evaluate((img: HTMLImageElement) => img.currentSrc);

/** A largura que o `sizes` diz e a da caixa na tela, de cada imagem com cópias. */
function declaredAndReal(page: Page, selector = 'picture:has(source[data-copies])') {
  return page.locator(selector).evaluateAll((pictures) => {
    const probe = document.createElement('div');
    probe.style.cssText =
      'position:fixed;top:-9999px;left:0;height:0;visibility:hidden;pointer-events:none;';
    document.body.appendChild(probe);
    try {
      return pictures.map((picture) => {
        const sizes = picture.querySelector('source')?.sizes ?? '';
        const chosen = sizes
          .split(',')
          .map((entry) => entry.trim())
          .map((entry) => /^(?:(\(.*\))\s+)?(.+)$/.exec(entry))
          .find((match) => match && (!match[1] || matchMedia(match[1]).matches));
        const expr = chosen?.[2] ?? '0px';
        probe.style.width = expr;
        const declared = probe.getBoundingClientRect().width;
        const img = picture.querySelector('img') as HTMLImageElement;
        return { sizes, declared, real: img.offsetWidth };
      });
    } finally {
      probe.remove();
    }
  });
}

/** Caixa de cada imagem, no pixel inteiro do layout. */
const boxes = (page: Page, selector: string) =>
  page.locator(selector).evaluateAll((imgs) =>
    imgs.map((img) => {
      const { offsetLeft, offsetTop, offsetWidth, offsetHeight } = img as HTMLImageElement;
      return [offsetLeft, offsetTop, offsetWidth, offsetHeight].join(' ');
    })
  );

/** Abre a página e espera as imagens que estão na tela. */
async function open(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await page.waitForLoadState('load');
}

const SCREENS = [
  // [tela, DPR, cópia da primeira peça do Acervo: a caixa × DPR]
  // Em <= 768 px o Acervo é grade vertical 2 colunas (`50vw - 22px`, #892):
  { name: 'celular do Lighthouse', width: 412, height: 823, dpr: 1.75, copy: 480 }, // 184 → 322
  { name: 'celular com DPR 3', width: 375, height: 812, dpr: 3, copy: 800 }, // 165.5 → 496.5 (sem 640w no archive → 800w)
  { name: 'desktop', width: 1920, height: 1080, dpr: 1, copy: 320 }, // 306
  { name: 'janela alta e estreita', width: 768, height: 1024, dpr: 1, copy: 480 }, // 362
  // Mais larga que 16:9: o palco das colagens passa a sair da altura.
  { name: 'janela larga', width: 1366, height: 600, dpr: 1, copy: 320 }, // 170
] as const;

for (const screen of SCREENS) {
  test.describe(screen.name, () => {
    test.use({
      viewport: { width: screen.width, height: screen.height },
      deviceScaleFactor: screen.dpr,
    });

    test('no Acervo, o navegador escolhe a cópia pela caixa da peça', async ({ page }) => {
      const asked: string[] = [];
      page.on('request', (request) => asked.push(request.url()));
      await open(page, '/archive');
      await expect
        .poll(() => firstImage(page).evaluate((img: HTMLImageElement) => img.currentSrc))
        .toContain(copyKey(`archive/${FIRST_PIECE}`, screen.copy));
      // A peça inteira não é baixada: nem o AVIF, nem o WebP, nem o fallback.
      expect(asked.filter((url) => url.includes(`/archive/${FIRST_PIECE}.`))).toEqual([]);

      const measured = await declaredAndReal(page);
      expect(measured).toHaveLength(49);
      for (const { sizes, declared, real } of measured) {
        expect(Math.abs(declared - real), `${sizes}: ${declared} × ${real}`).toBeLessThanOrEqual(1);
      }
      const srcset = await page.locator('source[data-copies]').first().getAttribute('srcset');
      expect(srcset?.split(', ').map((candidate) => candidate.split(' ')[1])).toEqual([
        ...COPY_WIDTHS.archive.map((width) => `${width}w`),
        '1080w',
      ]);
    });

    test('nas bandejas das colagens, cada peça usa a cópia da caixa dela', async ({ page }) => {
      const asked: string[] = [];
      page.on('request', (request) => asked.push(request.url()));
      await open(page, '/colagens');
      const isPortraitMobile = screen.width <= 768 && screen.height > screen.width;
      if (isPortraitMobile) {
        // No celular retrato (#105, opção A), as peças visíveis ficam na bandeja retrô horizontal
        // da base (miniaturas `52 px` com `loading="lazy"`): as visíveis usam cópias e nenhum
        // original é baixado antes de colar na folha.
        const firstDockImgs = page.locator('[data-colagens-dock-item] img');
        const visibleCount = await firstDockImgs.evaluateAll(
          (imgs) =>
            imgs.filter((img) => img.getBoundingClientRect().left < window.innerWidth).length
        );
        expect(visibleCount).toBeGreaterThan(0);
        await expect
          .poll(async () => {
            const srcs = await firstDockImgs.evaluateAll((imgs) =>
              imgs.map((img) => (img as HTMLImageElement).currentSrc)
            );
            return srcs.filter((src) => COPY_URL.test(src)).length;
          })
          .toBeGreaterThanOrEqual(visibleCount);
        expect(
          asked.filter((url) => R2_PUBLIC.test(url) && !COPY_URL.test(url) && /colagem/.test(url))
        ).toEqual([]);
        return;
      }

      const pieces = page.locator('[data-colagens-piece] img');
      const count = await pieces.count();
      const sources = () =>
        pieces.evaluateAll((imgs) => imgs.map((img) => (img as HTMLImageElement).currentSrc));
      await expect
        .poll(async () => (await sources()).filter((src) => COPY_URL.test(src)).length)
        .toBe(count);
      expect(
        asked.filter((url) => R2_PUBLIC.test(url) && !COPY_URL.test(url) && /colagem/.test(url))
      ).toEqual([]);

      const measured = await declaredAndReal(page);
      expect(measured).toHaveLength(count);
      for (const { sizes, declared, real } of measured) {
        expect(Math.abs(declared - real), `${sizes}: ${declared} × ${real}`).toBeLessThanOrEqual(1);
      }
    });

    test('as caixas são as mesmas com e sem cópias', async ({ page }) => {
      const isPortraitMobile = screen.width <= 768 && screen.height > screen.width;
      const colagensSelector = isPortraitMobile
        ? '[data-colagens-dock-item] img'
        : '[data-colagens-piece] img';
      for (const [path, selector] of [
        ['/archive', '.archive-item img'],
        ['/colagens', colagensSelector],
      ] as const) {
        await setCopies(true);
        await open(page, path);
        await expect(page.locator('source[data-copies]')).not.toHaveCount(0);
        const withCopies = await boxes(page, selector);
        await setCopies(false);
        await open(page, path);
        await expect(page.locator('source[data-copies]')).toHaveCount(0);
        expect(await boxes(page, selector)).toEqual(withCopies);
      }
    });
  });
}

test('o Lightbox abre o original e mostra a cópia da fila só enquanto ele carrega', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(`**/archive/${FIRST_PIECE}.avif`, async (route) => {
    await held;
    await route.fallback();
  });
  await open(page, '/archive');
  await expect
    .poll(() => firstImage(page).evaluate((img: HTMLImageElement) => img.currentSrc))
    .toMatch(COPY_URL);
  await page.locator('.archive-item').first().click();

  const img = page.locator('[data-archive-lightbox-img]');
  const picture = page.locator('[data-archive-lightbox-picture]');
  await expect(img).toHaveCSS('opacity', '0');
  await expect(picture).toHaveCSS('background-image', /-\d+w-e2e\.webp/);
  // A prévia fica sobre o mesmo fundo da peça (#718), nunca transparente.
  await expect(picture).toHaveCSS('background-color', 'rgb(242, 242, 242)');
  await expect(page.locator('[data-archive-lightbox-avif]')).toHaveAttribute(
    'srcset',
    new RegExp(`/archive/${FIRST_PIECE}\\.avif$`)
  );

  release();
  await expect(picture).toHaveCSS('background-image', 'none');
  await expect(img).toHaveCSS('opacity', '1');
  expect(await currentSrc(page, '[data-archive-lightbox-img]')).toMatch(
    new RegExp(`/archive/${FIRST_PIECE}\\.avif$`)
  );

  // De novo a mesma peça, agora do cache: a cópia não fica presa na tela.
  await page.keyboard.press('Escape');
  await page.locator('.archive-item').first().click();
  await expect(img).toHaveCSS('opacity', '1');
  await expect(picture).toHaveCSS('background-image', 'none');
});

test('o original carregado aparece mesmo se o decode() dele rejeitar', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  // O `decode()` pode rejeitar com a imagem já carregada (ex.: `EncodingError` no Chrome); a cópia
  // não pode ficar presa na caixa, com o original escondido.
  await page.addInitScript(() => {
    const decode = HTMLImageElement.prototype.decode;
    HTMLImageElement.prototype.decode = function rejectInLightbox(this: HTMLImageElement) {
      if (this.matches('[data-archive-lightbox-img]')) {
        return Promise.reject(new DOMException('decode falhou', 'EncodingError'));
      }
      return decode.call(this);
    };
  });
  await open(page, '/archive');
  await expect
    .poll(() => firstImage(page).evaluate((img: HTMLImageElement) => img.currentSrc))
    .toMatch(COPY_URL);
  await page.locator('.archive-item').first().click();
  const img = page.locator('[data-archive-lightbox-img]');
  await expect
    .poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0))
    .toBe(true);
  await expect(img).toHaveCSS('opacity', '1');
  await expect(page.locator('[data-archive-lightbox-picture]')).toHaveCSS(
    'background-image',
    'none'
  );
});

test('se o original do Lightbox falha, a cópia fica e o img quebrado continua escondido', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.route(`**/archive/${FIRST_PIECE}.avif`, (route) => route.abort());
  await open(page, '/archive');
  await expect
    .poll(() => firstImage(page).evaluate((img: HTMLImageElement) => img.currentSrc))
    .toMatch(COPY_URL);
  await page.locator('.archive-item').first().click();
  const img = page.locator('[data-archive-lightbox-img]');
  await expect
    .poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth === 0))
    .toBe(true);
  await expect(img).toHaveCSS('opacity', '0');
  await expect(page.locator('[data-archive-lightbox-picture]')).toHaveCSS(
    'background-image',
    /-\d+w-e2e\.webp/
  );
});

test.describe('a prancheta usa o original', () => {
  test.use({ viewport: { width: 1600, height: 900 } });

  const PIECE = 'colagem12';
  const PIECE_IMG = `[data-colagens-piece="${PIECE}"] img`;
  const ORIGINAL = new RegExp(`/colagens/${PIECE}\\.avif$`);

  async function dragToSheet(page: Page, piece = PIECE): Promise<void> {
    const grab = await page
      .locator(`[data-colagens-piece="${piece}"] [data-colagens-visual]`)
      .boundingBox();
    const sheet = await page.locator('[data-colagens-sheet]').boundingBox();
    if (!grab || !sheet) {
      throw new Error('peça ou folha sem caixa');
    }
    await page.mouse.move(grab.x + grab.width / 2, grab.y + grab.height / 2);
    await page.mouse.down();
    await page.mouse.move(sheet.x + sheet.width / 2, sheet.y + sheet.height / 2, { steps: 8 });
    await page.mouse.up();
    await expect(page.locator(`[data-colagens-piece="${piece}"]`)).toHaveAttribute(
      'data-loose',
      'true'
    );
  }

  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      const drawn: string[] = [];
      Object.assign(window, { drawn });
      const draw = CanvasRenderingContext2D.prototype.drawImage;
      CanvasRenderingContext2D.prototype.drawImage = function spy(
        this: CanvasRenderingContext2D,
        ...args: unknown[]
      ) {
        if (args[0] instanceof HTMLImageElement) {
          drawn.push(args[0].src);
        }
        return (draw as (...rest: unknown[]) => void).apply(this, args);
      } as typeof draw;
    });
  });

  test('agarrada, a peça passa ao original; as outras seguem na cópia, e o recarregar a mantém', async ({
    page,
  }) => {
    await open(page, '/colagens');
    await expect.poll(() => currentSrc(page, PIECE_IMG)).toMatch(COPY_URL);
    const before = await page.locator(PIECE_IMG).evaluate((img: HTMLImageElement) => ({
      width: img.offsetWidth,
      height: img.offsetHeight,
    }));
    await dragToSheet(page);
    await expect.poll(() => currentSrc(page, PIECE_IMG)).toMatch(ORIGINAL);
    // A troca não mexe na caixa.
    expect(
      await page.locator(PIECE_IMG).evaluate((img: HTMLImageElement) => ({
        width: img.offsetWidth,
        height: img.offsetHeight,
      }))
    ).toEqual(before);
    expect(await currentSrc(page, '[data-colagens-piece="colagem9"] img')).toMatch(COPY_URL);

    await page.reload();
    await expect(page.locator(`[data-colagens-piece="${PIECE}"]`)).toHaveAttribute(
      'data-loose',
      'true'
    );
    await expect.poll(() => currentSrc(page, PIECE_IMG)).toMatch(ORIGINAL);
  });

  test('a exportação desenha o original', async ({ page }) => {
    await open(page, '/colagens');
    await dragToSheet(page);
    await expect.poll(() => currentSrc(page, PIECE_IMG)).toMatch(ORIGINAL);
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'salvar imagem' }).click();
    await download;
    expect(await drawnUrls(page)).toEqual([expect.stringMatching(ORIGINAL)]);
  });

  test('a exportação usa o arquivo inteiro mesmo se o original não trocou a cópia', async ({
    page,
  }) => {
    // O AVIF nunca chega: a peça segue na cópia, e o PNG inteiro é o que vai para o arquivo.
    await page.route(`**/colagens/${PIECE}.avif`, (route) => route.abort());
    const fullPng = new RegExp(`/colagens/${PIECE}\\.png(\\?|$)`);
    const pngAsked: string[] = [];
    page.on('request', (request) => {
      if (fullPng.test(request.url())) {
        pngAsked.push(request.url());
      }
    });
    await open(page, '/colagens');
    await dragToSheet(page);
    expect(await currentSrc(page, PIECE_IMG)).toMatch(COPY_URL);
    // Outra peça na folha, já no original: o preparo da exportação a pede com CORS.
    await dragToSheet(page, 'colagem9');
    await expect
      .poll(() => currentSrc(page, '[data-colagens-piece="colagem9"] img'))
      .toMatch(/\/colagens\/colagem9\.avif$/);
    const prepared = page.waitForRequest(/\/colagens\/colagem9\.avif/);
    await page.getByRole('button', { name: 'salvar imagem' }).hover();
    await prepared;
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    );
    // O preparo não baixa o PNG inteiro da peça que ainda mostra a cópia (#696).
    expect(pngAsked).toEqual([]);

    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'salvar imagem' }).click();
    await download;
    expect(await drawnUrls(page)).toEqual(
      expect.arrayContaining([
        expect.stringMatching(fullPng),
        expect.stringMatching(/\/colagens\/colagem9\.avif$/),
      ])
    );
    expect((await drawnUrls(page)).filter((url) => COPY_URL.test(url))).toEqual([]);
  });

  /** As peças desenhadas no canvas, sem o alfinete nem `?cors=1`. */
  async function drawnUrls(page: Page): Promise<string[]> {
    const urls = await page.evaluate(() => (window as unknown as { drawn: string[] }).drawn);
    return urls.filter((url) => url.includes('/colagens/')).map((url) => url.split('?')[0] ?? url);
  }
});

test.describe('no toque, o ócio não baixa os originais', () => {
  // O `hasTouch` basta para o `(pointer: coarse)` no Chromium, sem o `isMobile`.
  test.use({ viewport: { width: 412, height: 823 }, hasTouch: true });

  /** A peça que o teste deixa sem cópias: o preparo no ócio tem de pedir o original dela. */
  const WITHOUT_COPIES = 'colagem9';

  test('o preparo da exportação só pede o original da peça em uso (#695)', async ({ page }) => {
    // Prova positiva de que o preparo rodou: uma peça sem cópias, como antes da #696, que o
    // `preloadAll` carrega com CORS. O `<source data-copies>` dela sai assim que é lido, antes do
    // script da página.
    await page.addInitScript((id) => {
      new MutationObserver((_, observer) => {
        const source = document.querySelector(`[data-colagens-piece="${id}"] source[data-copies]`);
        if (source) {
          source.remove();
          observer.disconnect();
        }
      }).observe(document, { childList: true, subtree: true });
    }, WITHOUT_COPIES);
    const originals: string[] = [];
    const prepared: string[] = [];
    page.on('request', async (request) => {
      const url = request.url();
      if (!R2_PUBLIC.test(url) || !/\/colagens\/[^/]+$/.test(url) || COPY_URL.test(url)) {
        return;
      }
      if (url.includes(`/colagens/${WITHOUT_COPIES}.`)) {
        // A carga com CORS do `loadCorsImage` leva `Origin`; a do `<img>` comum, não.
        if ((await request.allHeaders()).origin) {
          prepared.push(url);
        }
        return;
      }
      originals.push(url);
    });
    await open(page, '/colagens');
    await expect(
      page.locator(`[data-colagens-piece="${WITHOUT_COPIES}"] source[data-copies]`)
    ).toHaveCount(0);
    // O preparo roda no ócio (`requestIdleCallback`): o pedido com CORS da peça sem cópias prova
    // que ele rodou.
    await expect.poll(() => prepared.length, { timeout: 15_000 }).toBeGreaterThan(0);
    await page.evaluate(
      () => new Promise((resolve) => requestIdleCallback(() => requestIdleCallback(resolve)))
    );
    expect(originals).toEqual([]);
  });
});
