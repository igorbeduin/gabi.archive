import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expectMusicState, MUSIC_SHOWN } from './fixtures/corner';
import { settlePage } from './fixtures/settle';
import { expect, type Locator, type Page, test } from './fixtures/test';

/**
 * Showcase em rolagem contínua (ADR 019, #722): a `.showcase-layout` é um contêiner de rolagem
 * nativa, as mídias e os blocos de texto ficam numa coluna de ponta a ponta, com o mesmo vão
 * (`$showcase-media-gap`, `clamp(8px, 1.25vw, 24px)`) só entre itens consecutivos, e cada mídia tem a
 * largura do contêiner e a altura da própria proporção, sem corte.
 *
 * O fixture serve um PNG 8×8 para toda imagem do R2 e um GIF 1×1 para todo GIF (`fixtures/test.ts`):
 * as duas são mais estreitas que a tela e precisam aparecer ampliadas até a largura toda. Para a
 * proporção medida não ser sempre 1:1, langart (1920×1080 no catálogo) recebe um PNG 16:9 e o vídeo
 * de Djs Gostosas (1920×1200) recebe o `r2-video-16x10.webm` (64×40).
 */

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), 'fixtures');
const PNG_16x9 = readFileSync(join(FIXTURES, 'r2-image-16x9.png'));
const WEBM_16x10 = readFileSync(join(FIXTURES, 'r2-video-16x10.webm'));

/** O `$showcase-media-gap` numa viewport de largura `width`: `clamp(8px, 1.25vw, 24px)`. */
function expectedGap(width: number) {
  return Math.min(24, Math.max(8, width * 0.0125));
}

async function serveLangart16x9(page: Page) {
  await page.route(/\/showcase\/langart\.(png|webp|avif)$/, (route) =>
    route.fulfill({ status: 200, contentType: 'image/png', body: PNG_16x9 })
  );
}

async function serveDjsReel16x10(page: Page) {
  await page.route(/\/showcase\/djs-gostosas-reel\.webm$/, (route) =>
    route.fulfill({ status: 200, contentType: 'video/webm', body: WEBM_16x10 })
  );
}

/**
 * Dos controles em `selectors`, devolve os que estão cobertos no próprio centro (ou ausentes, ou
 * sem tamanho). A medida e o `elementFromPoint` saem do mesmo `evaluate`, sem intervalo entre os
 * dois, para o deslocamento da fileira do canto não cair entre eles (#738).
 */
async function coveredControls(page: Page, selectors: string[]): Promise<string[]> {
  return page.evaluate(
    (list) =>
      list.filter((selector) => {
        const el = document.querySelector(selector);
        if (!el) {
          return true;
        }
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) {
          return true;
        }
        const hit = document.elementFromPoint(
          rect.left + rect.width / 2,
          rect.top + rect.height / 2
        );
        return hit === null || !el.contains(hit);
      }),
    selectors
  );
}

/** Rola o contêiner do case até o item `index` (sem roda nem teclado: só para medir). */
async function scrollToItem(layout: Locator, index: number) {
  await layout.evaluate((el, i) => {
    const item = el.querySelectorAll('.showcase-item')[i];
    if (item) {
      el.scrollTop += item.getBoundingClientRect().top - el.getBoundingClientRect().top;
    }
  }, index);
}

/**
 * Carrega cada mídia do case (as de baixo são `lazy`: o contêiner rola até cada uma) e devolve, de
 * cada item da coluna, o retângulo, a proporção natural da mídia (`null` no texto) e a largura útil
 * do contêiner. Os retângulos são medidos com o contêiner de volta ao topo.
 */
async function measureItems(page: Page) {
  const layout = page.locator('.showcase-layout');
  const items = page.locator('.showcase-item');
  const count = await items.count();
  for (let i = 0; i < count; i++) {
    const media = items.nth(i).locator('img, video');
    if ((await media.count()) === 0) {
      continue;
    }
    await scrollToItem(layout, i);
    await expect
      .poll(() =>
        media.evaluate((el) =>
          el instanceof HTMLVideoElement
            ? el.videoWidth > 0
            : el instanceof HTMLImageElement && el.complete && el.naturalWidth > 0
        )
      )
      .toBe(true);
  }
  await layout.evaluate((el) => {
    el.scrollTop = 0;
  });
  return layout.evaluate((el) => {
    const container = el.getBoundingClientRect();
    return {
      clientWidth: el.clientWidth,
      top: container.top,
      left: container.left,
      items: [...el.querySelectorAll('.showcase-item')].map((item) => {
        const media = item.querySelector('img, video');
        const rect = (media ?? item).getBoundingClientRect();
        let natural: number | null = null;
        if (media instanceof HTMLVideoElement) {
          natural = media.videoWidth / media.videoHeight;
        } else if (media instanceof HTMLImageElement) {
          natural = media.naturalWidth / media.naturalHeight;
        }
        const box = item.getBoundingClientRect();
        return {
          isText: item.classList.contains('showcase-item--text'),
          natural,
          media: { left: rect.left, width: rect.width, height: rect.height },
          box: { top: box.top, bottom: box.bottom },
        };
      }),
    };
  });
}

test.describe('Showcase Route', () => {
  test('should render leticia-piercer case with content layer data', async ({ page }) => {
    const response = await page.goto('/showcase/leticia-piercer');

    expect(response?.status()).toBe(200);

    // M6-04: a tela tipográfica de 100dvh sumiu — o case abre direto na
    // mídia. O <h1> permanece só para hierarquia (visually-hidden).
    const title = page.locator('h1.visually-hidden');
    await expect(title).toHaveText('Leticila Piercer');
    await expect(page.locator('.showcase-layout__header')).toHaveCount(0);
    await expect(page.locator('h1.showcase-layout__title')).toHaveCount(0);

    await expect(page.locator('.showcase-item')).toHaveCount(4);
    const mediaItems = page.locator('.showcase-media');
    await expect(mediaItems).toHaveCount(4);
    await expect(mediaItems.first()).toBeInViewport();

    const images = page.locator('.showcase-media__image');
    await expect(images).toHaveCount(4);

    const video = page.locator('.showcase-media__video');
    await expect(video).toHaveCount(0);
  });

  /**
   * ADR 019: nada fica escondido. Todas as mídias estão na página ao mesmo tempo, uma embaixo da
   * outra, visíveis e na árvore de acessibilidade (antes, só a seção ativa ficava visível).
   */
  test('every media is visible, stacked in one column and in the accessibility tree', async ({
    page,
  }) => {
    await page.goto('/showcase/leticia-piercer');

    const items = page.locator('.showcase-item');
    await expect(items).toHaveCount(4);
    const styles = await items.evaluateAll((nodes) =>
      nodes.map((node) => {
        const style = getComputedStyle(node);
        const rect = node.getBoundingClientRect();
        return {
          visibility: style.visibility,
          opacity: style.opacity,
          position: style.position,
          top: rect.top,
          bottom: rect.bottom,
        };
      })
    );
    for (const [i, style] of styles.entries()) {
      expect(style.visibility, `item ${i}`).toBe('visible');
      expect(style.opacity, `item ${i}`).toBe('1');
      expect(style.position, `item ${i}`).toBe('static');
      if (i > 0) {
        expect(style.top, `item ${i} below item ${i - 1}`).toBeGreaterThan(styles[i - 1].bottom);
      }
    }
    await expect(page.getByRole('img', { name: 'Leticila Piercer' })).toHaveCount(4);
    // Nenhum resto do modelo de seções nem do enquadramento (#391, #528). O `canvas` é procurado
    // só no conteúdo do case: o `pixel-trail-canvas` do rastro do cursor (c88d570) é criado fora
    // dele, depois da primeira pintura, e não é resto do enquadramento (#738).
    await expect(
      page.locator('.showcase-section, [data-fit], .showcase-layout canvas')
    ).toHaveCount(0);
  });

  /** ADR 019: a roda rola o contêiner de forma nativa até a última mídia, sem troca de seção. */
  test('the wheel scrolls the case natively down to the last media', async ({ page, hasTouch }) => {
    test.skip(hasTouch, 'mouse.wheel não vale em aparelho de toque; o toque é o teste abaixo');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto('/showcase/leticia-piercer');

    const layout = page.locator('.showcase-layout');
    const box = await layout.boundingBox();
    await page.mouse.move((box?.width ?? 1280) / 2, (box?.height ?? 720) / 2);
    const last = page.locator('.showcase-media').last();
    await expect
      .poll(
        async () => {
          await page.mouse.wheel(0, 1200);
          return last.evaluate((el) => {
            const rect = el.getBoundingClientRect();
            return rect.top < window.innerHeight && rect.bottom > 0;
          });
        },
        { timeout: 10_000 }
      )
      .toBe(true);
    expect(await layout.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  });

  test.describe('touch', () => {
    test.use({ hasTouch: true });

    test('a swipe up scrolls the case natively', async ({ page, browserName }) => {
      test.skip(browserName !== 'chromium', 'gesto de toque via CDP');
      await page.emulateMedia({ reducedMotion: 'no-preference' });
      await page.goto('/showcase/leticia-piercer');

      const layout = page.locator('.showcase-layout');
      await expect(layout).toBeVisible();
      // Coordenadas relativas à viewport: o projeto Mobile Chrome tem ~393px de largura.
      const { width, height } = page.viewportSize() ?? { width: 1280, height: 720 };
      const x = Math.round(width / 2);
      const startY = Math.round(height * 0.8);
      const endY = Math.round(height * 0.3);
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x, y: startY }],
      });
      for (let i = 1; i <= 10; i++) {
        await cdp.send('Input.dispatchTouchEvent', {
          type: 'touchMove',
          touchPoints: [{ x, y: Math.round(startY + ((endY - startY) * i) / 10) }],
        });
      }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await expect.poll(() => layout.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    });
  });
});

/**
 * ADR 019: a primeira mídia começa no topo da tela e é o LCP do case; sai `eager` com
 * `fetchpriority="high"`, e as outras continuam `lazy`. Imagem (Leticila Piercer) e GIF (o 2º item de
 * Djs Gostosas fica `lazy`, depois da imagem do topo).
 */
test.describe('Showcase first media loading (ADR 019)', () => {
  test('the first image is eager with high priority, the next ones stay lazy', async ({ page }) => {
    await page.goto('/showcase/leticia-piercer');
    const images = page.locator('.showcase-media img');
    await expect(images).toHaveCount(4);
    await expect(images.nth(0)).toHaveAttribute('loading', 'eager');
    await expect(images.nth(0)).toHaveAttribute('fetchpriority', 'high');
    for (const i of [1, 2, 3]) {
      await expect(images.nth(i), `image ${i}`).toHaveAttribute('loading', 'lazy');
      await expect(images.nth(i), `image ${i}`).not.toHaveAttribute('fetchpriority', 'high');
    }
  });

  test('a GIF after the first media stays lazy', async ({ page }) => {
    await page.goto('/showcase/djs-gostosas');
    const media = page.locator('.showcase-media img');
    await expect(media).toHaveCount(2);
    await expect(media.nth(0)).toHaveAttribute('loading', 'eager');
    await expect(media.nth(1)).toHaveAttribute('loading', 'lazy');
    await expect(media.nth(1)).not.toHaveAttribute('fetchpriority', 'high');
  });
});

test.describe('Showcase rendered per request (ADR 011)', () => {
  test('an unknown slug answers a real 404', async ({ page }) => {
    const response = await page.goto('/showcase/nao-existe-este-case');
    expect(response?.status()).toBe(404);
    await expect(page.locator('.not-found__title')).toBeVisible();
  });

  test('an unknown route answers a real 404', async ({ page }) => {
    const response = await page.goto('/rota-que-nao-existe');
    expect(response?.status()).toBe(404);
  });
});

/**
 * ADR 019: a largura define o tamanho. Cada mídia ocupa a largura do contêiner e tem a altura da
 * própria proporção (1 px de tolerância), sem corte nem área sobrando; o vão entre itens
 * consecutivos é o token, e não há vão antes da primeira mídia nem nas laterais.
 */
test.describe('Showcase full-width media, no crop (ADR 019)', () => {
  const runs = [
    { name: 'desktop 1920×1080', viewport: { width: 1920, height: 1080 } },
    { name: 'laptop 1280×657', viewport: { width: 1280, height: 657 } },
    { name: 'phone 390×844', viewport: { width: 390, height: 844 } },
  ];

  for (const { name, viewport } of runs) {
    test(`image, GIF and video take the whole width at their own ratio (${name})`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      await serveDjsReel16x10(page);
      await page.goto('/showcase/djs-gostosas');

      const measured = await measureItems(page);
      expect(measured.items).toHaveLength(3);
      // As três: imagem (PNG 8×8 do fixture), GIF (1×1) e vídeo 16:10.
      expect(measured.items.map((item) => item.natural)).toEqual([1, 1, 1.6]);
      for (const [i, item] of measured.items.entries()) {
        expect(Math.abs(item.media.left - measured.left), `item ${i} left`).toBeLessThanOrEqual(1);
        expect(
          Math.abs(item.media.width - measured.clientWidth),
          `item ${i} width`
        ).toBeLessThanOrEqual(1);
        expect(
          Math.abs(item.media.height - item.media.width / (item.natural ?? 1)),
          `item ${i} height`
        ).toBeLessThanOrEqual(1);
      }
      // A primeira mídia começa no topo da tela, sem vão.
      expect(Math.abs(measured.items[0].box.top - measured.top)).toBeLessThanOrEqual(1);
      const gap = expectedGap(viewport.width);
      for (let i = 1; i < measured.items.length; i++) {
        expect(
          Math.abs(measured.items[i].box.top - measured.items[i - 1].box.bottom - gap),
          `gap before item ${i}`
        ).toBeLessThanOrEqual(1);
      }
    });
  }

  test('a 16:9 media on 1920×1080 is exactly 1920×1080', async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await serveLangart16x9(page);
    await page.goto('/showcase/langart');

    const measured = await measureItems(page);
    expect(measured.items).toHaveLength(1);
    const [item] = measured.items;
    // A rota pegou: o arquivo servido é 16:9, não o PNG 8×8 do fixture.
    expect(item.natural).toBeCloseTo(16 / 9, 3);
    expect(Math.abs(item.media.width - 1920)).toBeLessThanOrEqual(1);
    expect(Math.abs(item.media.height - 1080)).toBeLessThanOrEqual(1);
  });

  test('the gap is the same between media and text, and shows the page background', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/showcase/a-leste');
    await settlePage(page);

    const measured = await measureItems(page);
    expect(measured.items.map((item) => item.isText)).toEqual([false, true, false, true]);
    for (let i = 1; i < measured.items.length; i++) {
      expect(
        Math.abs(measured.items[i].box.top - measured.items[i - 1].box.bottom - expectedGap(1280)),
        `gap before item ${i}`
      ).toBeLessThanOrEqual(1);
    }
    // Sem fundo próprio nos itens nem no contêiner: o vão é o cinza da página (#f2f2f2).
    await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(242, 242, 242)');
    await expect(page.locator('.showcase-layout')).toHaveCSS(
      'background-color',
      'rgba(0, 0, 0, 0)'
    );
    for (const item of await page.locator('.showcase-item').all()) {
      await expect(item).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    }
  });

  test('the layout is the same with and without reduced motion', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto('/showcase/a-leste');
    await settlePage(page);
    const animated = await measureItems(page);

    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.reload();
    await settlePage(page);
    const reduced = await measureItems(page);
    // A Leste: imagem, texto, imagem, texto. Sem os itens, as duas medições vazias seriam iguais.
    expect(animated.items).toHaveLength(4);
    expect(reduced).toEqual(animated);
  });

  test('the floating controls stay on top of a full-width media', async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.route('**/catalogs/music.manifest.json', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'Access-Control-Allow-Origin': '*' },
        body: JSON.stringify({
          version: 1,
          catalog: 'music',
          mode: 'loop',
          order: ['lullaby'],
          items: {
            lullaby: { id: 'lullaby', key: 'music/lullaby.mp3', title: 'Lullaby', ext: 'mp3' },
          },
        }),
      })
    );
    await serveLangart16x9(page);
    await page.goto('/showcase/langart');
    await expect(page.locator('.showcase-media img')).toHaveAttribute('data-loaded', 'true');

    const controls = [
      '#return-button',
      '#nav-trigger',
      '[data-locale-switch]',
      '[data-music-toggle]',
    ];
    // O botão de música só aparece depois da cadeia de esperas do player (#750).
    await expectMusicState(page, MUSIC_SHOWN);
    // O locator é estrito: além de visível, garante um elemento único por seletor, o que o
    // `querySelector` de `coveredControls` não confere.
    for (const selector of controls) {
      await expect(page.locator(selector), selector).toBeVisible();
    }
    // #738: a fileira do canto (voltar, idioma, música) se desloca quando o botão de música entra
    // e quando as fontes chegam. O poll repete a medida até o layout assentar; um controle que
    // fique por baixo da mídia continua na lista dos cobertos, e o poll falha.
    await settlePage(page);
    await expect
      .poll(() => coveredControls(page, controls), {
        message: 'controles cobertos por outro elemento no centro',
        timeout: 10_000,
      })
      .toEqual([]);
  });
});

/**
 * #348 / ADR 017, com o ADR 019 — blocos de texto do case entre as mídias, na ordem da lista
 * `media`, como itens da coluna. O fixture de A Leste: imagem → texto (2 parágrafos) → imagem →
 * ficha técnica (com título).
 */
test.describe('Showcase text blocks (#348)', () => {
  test('text blocks are items of the column, in the order of the media list', async ({ page }) => {
    await page.goto('/showcase/a-leste');

    const items = page.locator('.showcase-item');
    await expect(items).toHaveCount(4);
    await expect(items.nth(0).locator('.showcase-media')).toHaveCount(1);
    await expect(items.nth(1)).toHaveClass(/showcase-item--text/);
    await expect(items.nth(2).locator('.showcase-media')).toHaveCount(1);
    await expect(items.nth(3)).toHaveClass(/showcase-item--text/);

    const firstText = items.nth(1).locator('.showcase-text__paragraph');
    await expect(firstText).toHaveText([
      'Texto de exemplo do case (fixture da #348).',
      'Segundo parágrafo do mesmo bloco.',
    ]);
    await expect(items.nth(3).locator('.showcase-text__title')).toHaveText('FICHA TÉCNICA');
    // A descrição do case continua só no SEO, fora da página.
    await expect(page.locator('main')).not.toContainText('Case selecionado');

    // Rolando o contêiner, a ficha técnica do fim chega à tela.
    const title = items.nth(3).locator('.showcase-text__title');
    await title.scrollIntoViewIfNeeded();
    await expect(title).toBeInViewport();
  });

  test('the text box follows the Figma (1400 of 1920, ~253 from the left)', async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto('/showcase/a-leste');

    const box = await page.locator('.showcase-text').first().boundingBox();
    expect(box?.width).toBeCloseTo(1400, -1);
    expect(box?.x).toBeCloseTo(253, -1);
  });

  /**
   * ADR 019: o texto longo corre na página. A caixa tem a altura do próprio texto (não rola por
   * dentro) e o fim dele se alcança rolando o case. O fixture de Fylhas do Dragão tem um texto de
   * 24 parágrafos, maior que a tela.
   */
  test('a long text grows its item instead of scrolling inside a box', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 640 });
    await page.goto('/showcase/fylhas-do-dragao');
    await settlePage(page);

    const text = page.locator('.showcase-text');
    await expect(text).toHaveCount(1);
    const metrics = await text.evaluate((el) => ({
      overflowY: getComputedStyle(el).overflowY,
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
    }));
    expect(metrics.overflowY).toBe('visible');
    expect(metrics.scrollHeight).toBeLessThanOrEqual(metrics.clientHeight + 1);
    expect(metrics.clientHeight).toBeGreaterThan(640);

    const lastParagraph = text.locator('.showcase-text__paragraph').last();
    await lastParagraph.scrollIntoViewIfNeeded();
    await expect(lastParagraph).toBeInViewport();
    expect(await page.locator('.showcase-layout').evaluate((el) => el.scrollTop)).toBeGreaterThan(
      0
    );
  });

  test('the English page shows the English text', async ({ page }) => {
    await page.goto('/en/showcase/a-leste');
    await expect(page.locator('.showcase-text__paragraph').first()).toHaveText(
      'Sample case text (fixture for #348).'
    );
    await expect(page.locator('.showcase-text__title')).toHaveText('CREDITS');
  });
});

/**
 * ADR 019, acessibilidade: a raiz é uma região nomeada pelo título do case, alcançável por Tab, e
 * com o foco nela as teclas rolam pelo próprio navegador (antes, um script trocava de seção). Nada
 * rouba o foco na abertura.
 */
test.describe('Showcase keyboard and region (ADR 019)', () => {
  test('the case does not take the focus when it opens', async ({ page }) => {
    await page.goto('/showcase/a-leste');
    await expect(page.locator('.showcase-item').first()).toBeVisible();
    expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
  });

  test('Tab reaches the named region, and PageDown, Space, End and Home scroll it', async ({
    page,
    hasTouch,
  }) => {
    test.skip(hasTouch, 'teclado físico');
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/showcase/leticia-piercer');

    const region = page.getByRole('region', { name: 'Leticila Piercer' });
    await expect(region).toHaveCount(1);
    await expect(region).toHaveClass(/showcase-layout/);
    await expect(region).toHaveAttribute('tabindex', '0');

    // A raiz entra na ordem do Tab (depois dos controles do canto).
    let focused = false;
    for (let i = 0; i < 15 && !focused; i++) {
      await page.keyboard.press('Tab');
      focused = await region.evaluate((el) => el === document.activeElement);
    }
    expect(focused).toBe(true);

    const scrollTop = () => region.evaluate((el) => el.scrollTop);
    const maxScroll = await region.evaluate((el) => el.scrollHeight - el.clientHeight);
    expect(maxScroll).toBeGreaterThan(720);

    await page.keyboard.press('PageDown');
    await expect.poll(scrollTop).toBeGreaterThan(0);
    const afterPageDown = await scrollTop();

    await page.keyboard.press('Space');
    await expect.poll(scrollTop).toBeGreaterThan(afterPageDown);

    await page.keyboard.press('End');
    await expect.poll(scrollTop).toBeGreaterThanOrEqual(maxScroll - 1);

    await page.keyboard.press('Home');
    await expect.poll(scrollTop).toBe(0);
    await expect(region).toBeFocused();
  });
});
