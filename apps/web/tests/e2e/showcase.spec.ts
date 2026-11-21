import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WHEEL_GESTURE_GAP_MS } from '../../src/lib/showcase-text-scroll';
import { settlePage } from './fixtures/settle';
import { expect, type Locator, type Page, test } from './fixtures/test';

async function wheelDown(page: import('@playwright/test').Page) {
  await page.evaluate(() => {
    window.dispatchEvent(
      new WheelEvent('wheel', {
        deltaY: 120,
        bubbles: true,
        cancelable: true,
      })
    );
  });
}

/** O Observer do Showcase ligado (#190): a 1ª seção já vem `--active` do SSR, antes dele. */
async function waitShowcaseBound(page: import('@playwright/test').Page) {
  await expect(page.locator('.showcase-layout')).toHaveAttribute('data-showcase-bound', 'true');
}

/** Fim da animação entre seções (#202): até lá, o `goToSection` ignora o wheel. */
async function waitShowcaseIdle(page: import('@playwright/test').Page) {
  await expect(page.locator('.showcase-layout')).not.toHaveAttribute(
    'data-showcase-animating',
    'true'
  );
}

/**
 * Um gesto longo pode avançar mais de uma seção: cada 50px (tolerance) de
 * arrasto depois do fim da animação (~1.1s) dispara outro `onUp`. Sob carga,
 * os passos via CDP ficam lentos o bastante para isso, então o teste exige
 * só que tenha saído da primeira seção para frente (voltar dali é no-op).
 */
async function expectAdvancedFromFirst(page: import('@playwright/test').Page) {
  const sections = page.locator('.showcase-section');
  await expect(sections.first()).not.toHaveClass(/showcase-section--active/, { timeout: 3000 });
  await expect(page.locator('.showcase-section--active')).toHaveCount(1);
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

    const mediaItems = page.locator('.showcase-media');
    await expect(mediaItems).toHaveCount(4);
    await expect(mediaItems.first()).toBeInViewport();

    const images = page.locator('.showcase-media__image');
    await expect(images).toHaveCount(4);

    const video = page.locator('.showcase-media__video');
    await expect(video).toHaveCount(0);
  });

  /**
   * Cada mídia é uma seção de viewport; wheel/Observer leva à última.
   * Presença no DOM não basta — a seção ativa precisa trocar.
   */
  test('should reach the last media section via Observer wheel', async ({ page }) => {
    test.slow();
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto('/showcase/leticia-piercer');

    const sections = page.locator('.showcase-section');
    await expect(sections).toHaveCount(4);
    await expect(sections.first()).toHaveClass(/showcase-section--active/);
    await waitShowcaseBound(page);

    await wheelDown(page);
    await expect(sections.nth(1)).toHaveClass(/showcase-section--active/, { timeout: 3000 });
    await waitShowcaseIdle(page);

    await wheelDown(page);
    await expect(sections.nth(2)).toHaveClass(/showcase-section--active/, { timeout: 3000 });
    await waitShowcaseIdle(page);

    await wheelDown(page);
    await expect(sections.nth(3)).toHaveClass(/showcase-section--active/, { timeout: 3000 });
    await expect(page.locator('.showcase-media').last()).toBeInViewport();
  });

  /**
   * #45 — arrastar para cima (touch/pointer) avança, como a roda para baixo.
   * Antes o Observer tratava `onUp` como "voltar" para todos os tipos, e o
   * drag nativo da imagem cortava o arrasto com o mouse.
   */
  test('dragging up with the pointer advances to the next section', async ({ page, hasTouch }) => {
    // Com touch, o Observer escuta touch events (não pointer): o mouse do
    // Playwright não chega a ele. O caso touch é coberto logo abaixo.
    test.skip(hasTouch, 'Observer listens to touch events on touch devices');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto('/showcase/leticia-piercer');

    const sections = page.locator('.showcase-section');
    await expect(sections.first()).toHaveClass(/showcase-section--active/);
    await waitShowcaseBound(page);

    const { width, height } = page.viewportSize() ?? { width: 1280, height: 720 };
    await page.mouse.move(width / 2, height * 0.8);
    await page.mouse.down();
    await page.mouse.move(width / 2, height * 0.3, { steps: 12 });
    await page.mouse.up();

    await expectAdvancedFromFirst(page);
  });

  test.describe('touch', () => {
    test.use({ hasTouch: true });

    test('swiping up advances to the next section', async ({ page, browserName }) => {
      test.skip(browserName !== 'chromium', 'touch via CDP');
      await page.emulateMedia({ reducedMotion: 'no-preference' });
      await page.goto('/showcase/leticia-piercer');

      const sections = page.locator('.showcase-section');
      await expect(sections.first()).toHaveClass(/showcase-section--active/);
      await waitShowcaseBound(page);

      // Coordenadas relativas à viewport: o projeto Mobile Chrome tem
      // ~393px de largura.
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

      await expectAdvancedFromFirst(page);
    });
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
 * #348 / ADR 017 — blocos de texto do case entre as mídias, na ordem da lista `media`. O fixture
 * de A Leste: imagem → texto (2 parágrafos) → imagem → ficha técnica (com título).
 */
test.describe('Showcase text blocks (#348)', () => {
  test('text blocks are sections between the media, reached by the Observer', async ({ page }) => {
    test.slow();
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto('/showcase/a-leste');

    const sections = page.locator('.showcase-section');
    await expect(sections).toHaveCount(4);
    await expect(sections.nth(0).locator('.showcase-media')).toHaveCount(1);
    await expect(sections.nth(1)).toHaveClass(/showcase-section--text/);
    await expect(sections.nth(2).locator('.showcase-media')).toHaveCount(1);
    await expect(sections.nth(3)).toHaveClass(/showcase-section--text/);

    const firstText = sections.nth(1).locator('.showcase-text__paragraph');
    await expect(firstText).toHaveText([
      'Texto de exemplo do case (fixture da #348).',
      'Segundo parágrafo do mesmo bloco.',
    ]);
    await expect(sections.nth(3).locator('.showcase-text__title')).toHaveText('FICHA TÉCNICA');
    // A descrição do case continua só no SEO, fora da página.
    await expect(page.locator('main')).not.toContainText('Case selecionado');

    await waitShowcaseBound(page);
    await wheelDown(page);
    await expect(sections.nth(1)).toHaveClass(/showcase-section--active/, { timeout: 3000 });
    await expect(firstText.first()).toBeInViewport();
    await waitShowcaseIdle(page);

    await wheelDown(page);
    await expect(sections.nth(2)).toHaveClass(/showcase-section--active/, { timeout: 3000 });
    await waitShowcaseIdle(page);

    await wheelDown(page);
    await expect(sections.nth(3)).toHaveClass(/showcase-section--active/, { timeout: 3000 });
    await expect(sections.nth(3).locator('.showcase-text__title')).toBeInViewport();
  });

  test('the text box follows the Figma (1400 of 1920, ~253 from the left, #f3f3f3)', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/showcase/a-leste');

    const box = await page.locator('.showcase-text').first().boundingBox();
    expect(box?.width).toBeCloseTo(1400, -1);
    expect(box?.x).toBeCloseTo(253, -1);
    await expect(page.locator('.showcase-section--text').first()).toHaveCSS(
      'background-color',
      'rgb(243, 243, 243)'
    );
  });

  test('with reduced motion, every text block is reachable by native scroll', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/showcase/a-leste');

    const title = page.locator('.showcase-text__title');
    await title.scrollIntoViewIfNeeded();
    await expect(title).toBeInViewport();
    await expect(title).toHaveText('FICHA TÉCNICA');
  });

  test('a text longer than the screen starts at the top, without the title cut off', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 640 });
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto('/showcase/a-leste');

    // Só o layout: alonga o texto da ficha técnica no próprio DOM do teste.
    const box = page.locator('.showcase-text').last();
    await box.evaluate((el) => {
      const paragraph = el.querySelector('.showcase-text__paragraph');
      for (let i = 0; i < 40; i++) {
        el.append(paragraph?.cloneNode(true) as Node);
      }
    });
    const [boxRect, titleRect] = await Promise.all([
      box.boundingBox(),
      box.locator('.showcase-text__title').boundingBox(),
    ]);
    expect(boxRect && titleRect).toBeTruthy();
    // Com `center` puro, o excesso subia além do topo da caixa e o título ficava inalcançável.
    expect(titleRect?.y ?? -1).toBeGreaterThanOrEqual(boxRect?.y ?? 0);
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
 * #370 — com animação, o texto maior que a tela (fixture de Fylhas do Dragão: capa → texto longo →
 * imagem) se lê até o fim dentro da caixa, pela roda, pelo arrasto e pelo toque, sem trocar de
 * seção; com o texto no fim (ou no início, subindo), o gesto seguinte troca de seção.
 */
test.describe('Showcase long text (#370)', () => {
  const LONG_TEXT_CASE = '/showcase/fylhas-do-dragao';

  async function scrollState(box: Locator) {
    return box.evaluate((el) => ({
      top: el.scrollTop,
      max: el.scrollHeight - el.clientHeight,
    }));
  }

  /** Dois quadros: o `update` do Observer roda no rAF, e a troca de seção sairia nele. */
  async function nextFrames(page: Page) {
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    );
  }

  /**
   * Passa a anotar se cada evento `type` chegou cancelado ao fim do caminho (bolha na janela, depois
   * do `Observer`). Devolve a função que entrega (e zera) o que foi anotado. Desde a #477, a roda e o
   * toque sobre a caixa do texto ficam com o navegador: nenhum deles é cancelado.
   */
  async function recordPrevented(page: Page, type: 'wheel' | 'touchmove') {
    await page.evaluate((eventType) => {
      const log: boolean[] = [];
      (window as unknown as { __prevented: boolean[] }).__prevented = log;
      window.addEventListener(eventType, (event) => log.push(event.defaultPrevented), {
        passive: true,
      });
    }, type);
    return () =>
      page.evaluate(() => (window as unknown as { __prevented: boolean[] }).__prevented.splice(0));
  }

  /**
   * Relógio dos toques do CDP (`timestamp`, em s): nunca volta, mesmo com o `touchEnd` datado no
   * futuro, e cada gesto reserva `span` s. Parte da hora real, para não ficar para trás dela.
   */
  function touchClock(span = 0.4) {
    let last = 0;
    return () => {
      const t0 = Math.max(last, Date.now() / 1000);
      last = t0 + span;
      return t0;
    };
  }

  /** Pausa sem roda que encerra o gesto da roda (`WHEEL_GESTURE_GAP_MS`): o próximo é outro gesto. */
  async function endWheelGesture(page: Page) {
    const pause = WHEEL_GESTURE_GAP_MS + 150;
    await page.waitForTimeout(pause); // espera-fixa: o gesto da roda só acaba com o tempo sem roda
  }

  /** Abre o case com animação e chega à seção do texto longo, que precisa transbordar a caixa. */
  async function openLongText(page: Page, advance: () => Promise<void>) {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto(LONG_TEXT_CASE);
    await settlePage(page);
    const sections = page.locator('.showcase-section');
    await expect(sections).toHaveCount(3);
    await expect(sections.nth(1)).toHaveClass(/showcase-section--text/);
    await waitShowcaseBound(page);

    await advance();
    await expect(sections.nth(1)).toHaveClass(/showcase-section--active/, { timeout: 3000 });
    await waitShowcaseIdle(page);

    const box = sections.nth(1).locator('.showcase-text');
    const { top, max } = await scrollState(box);
    expect(top).toBe(0);
    // Com a fonte do site (Archivo Narrow), o texto do fixture passa bem da altura da caixa.
    expect(max).toBeGreaterThan(200);
    return { sections, box };
  }

  /**
   * Repete `gesture` até a caixa chegar ao fim (`direction` 1) ou ao início (-1), conferindo que a
   * seção do texto continua a ativa. Devolve quantos gestos foram.
   */
  async function readText(
    page: Page,
    textSection: Locator,
    box: Locator,
    direction: 1 | -1,
    gesture: () => Promise<void>
  ) {
    for (let count = 1; count <= 40; count++) {
      await gesture();
      await nextFrames(page);
      await expect(textSection).toHaveClass(/showcase-section--active/);
      const { top, max } = await scrollState(box);
      if (direction === 1 ? top >= max - 1 : top <= 1) {
        return count;
      }
    }
    throw new Error('a caixa de texto não chegou ao fim');
  }

  test.describe('desktop', () => {
    test.use({ viewport: { width: 1280, height: 720 } });

    test('the wheel reads the long text to the end, then the next gesture changes section', async ({
      page,
    }) => {
      test.slow();
      const { sections, box } = await openLongText(page, async () => {
        await page.mouse.move(640, 360);
        await page.mouse.wheel(0, 120);
      });
      const boxRect = await box.boundingBox();
      expect(boxRect).toBeTruthy();
      await page.mouse.move(
        (boxRect?.x ?? 0) + (boxRect?.width ?? 0) / 2,
        (boxRect?.y ?? 0) + (boxRect?.height ?? 0) / 2
      );
      await endWheelGesture(page);

      const prevented = await recordPrevented(page, 'wheel');
      const gestures = await readText(page, sections.nth(1), box, 1, () =>
        page.mouse.wheel(0, 120)
      );
      expect(gestures).toBeGreaterThan(1);
      await expect(box.locator('.showcase-text__paragraph').last()).toBeInViewport();
      // A roda sobre a caixa rolou pelo navegador (#477), sem `preventDefault`.
      const wheels = await prevented();
      expect(wheels.length).toBeGreaterThan(0);
      expect(wheels).not.toContain(true);

      await endWheelGesture(page);
      await page.mouse.wheel(0, 120);
      await expect(sections.nth(2)).toHaveClass(/showcase-section--active/, { timeout: 3000 });
      await waitShowcaseIdle(page);

      // Subindo: volta ao texto (no fim), lê até o início e só então volta à capa.
      await page.mouse.wheel(0, -120);
      await expect(sections.nth(1)).toHaveClass(/showcase-section--active/, { timeout: 3000 });
      await waitShowcaseIdle(page);
      await endWheelGesture(page);
      await readText(page, sections.nth(1), box, -1, () => page.mouse.wheel(0, -120));
      await expect(box.locator('.showcase-text__paragraph').first()).toBeInViewport();

      await endWheelGesture(page);
      await page.mouse.wheel(0, -120);
      await expect(sections.nth(0)).toHaveClass(/showcase-section--active/, { timeout: 3000 });
    });

    test('dragging with the mouse scrolls the long text instead of changing section', async ({
      page,
    }) => {
      const { sections, box } = await openLongText(page, async () => {
        await page.mouse.move(640, 360);
        await page.mouse.wheel(0, 120);
      });
      await page.mouse.move(640, 600);
      await page.mouse.down();
      await page.mouse.move(640, 200, { steps: 12 });
      await page.mouse.up();
      await nextFrames(page);

      await expect(sections.nth(1)).toHaveClass(/showcase-section--active/);
      const { top } = await scrollState(box);
      expect(top).toBeGreaterThan(300);
    });

    test('a text that fits the screen still changes section on the first gesture', async ({
      page,
    }) => {
      await page.emulateMedia({ reducedMotion: 'no-preference' });
      await page.goto('/showcase/a-leste');
      await settlePage(page);
      const sections = page.locator('.showcase-section');
      await waitShowcaseBound(page);
      await page.mouse.move(640, 360);
      await page.mouse.wheel(0, 120);
      await expect(sections.nth(1)).toHaveClass(/showcase-section--active/, { timeout: 3000 });
      await waitShowcaseIdle(page);

      const { max } = await scrollState(sections.nth(1).locator('.showcase-text'));
      expect(max).toBeLessThanOrEqual(0);
      await endWheelGesture(page);
      await page.mouse.wheel(0, 120);
      await expect(sections.nth(2)).toHaveClass(/showcase-section--active/, { timeout: 3000 });
    });
  });

  test.describe('phone (touch)', () => {
    test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

    test('swipes read the long text to the end and back, then change section', async ({
      page,
      browserName,
    }) => {
      test.skip(browserName !== 'chromium', 'touch via CDP');
      test.slow();
      const cdp = await page.context().newCDPSession(page);
      const x = 195;
      // Um único `touchMove` até o destino (#504). Com dez passos esperados um a um, o swipe de
      // 300 px durava quase 2 s com a máquina carregada; a troca de seção acaba em ~1,1 s e o
      // Observer (`tolerance: 50`) dispara outro `onUp`/`onDown` a cada 50 px do mesmo arrasto depois
      // disso, então um swipe lento pulava o texto (capa → imagem). Com um passo só, o arrasto soma
      // 300 px de uma vez: um `onUp`/`onDown` por swipe, em qualquer velocidade da máquina.
      // Desde a #477 o navegador rola a caixa, com inércia: o dedo fica parado 300 ms antes de soltar
      // (no `timestamp` do CDP, sem esperar de verdade), a inércia some, e cada swipe lê ~300 px do
      // texto (menos a folga do toque do Chrome), sem chegar ao fim de uma vez.
      const nextT0 = touchClock();
      const swipe = async (fromY: number, toY: number) => {
        const t0 = nextT0();
        await cdp.send('Input.dispatchTouchEvent', {
          type: 'touchStart',
          touchPoints: [{ x, y: fromY }],
          timestamp: t0,
        });
        await cdp.send('Input.dispatchTouchEvent', {
          type: 'touchMove',
          touchPoints: [{ x, y: toY }],
          timestamp: t0 + 0.05,
        });
        await cdp.send('Input.dispatchTouchEvent', {
          type: 'touchEnd',
          touchPoints: [],
          timestamp: t0 + 0.35,
        });
      };
      const swipeUp = () => swipe(600, 300);
      const swipeDown = () => swipe(300, 600);

      const { sections, box } = await openLongText(page, swipeUp);

      const prevented = await recordPrevented(page, 'touchmove');
      const gestures = await readText(page, sections.nth(1), box, 1, swipeUp);
      expect(gestures).toBeGreaterThan(1);
      await expect(box.locator('.showcase-text__paragraph').last()).toBeInViewport();
      // O toque sobre a caixa rolou pelo navegador (#477), sem `preventDefault`.
      const moves = await prevented();
      expect(moves.length).toBeGreaterThan(0);
      expect(moves).not.toContain(true);

      await swipeUp();
      await expect(sections.nth(2)).toHaveClass(/showcase-section--active/, { timeout: 3000 });
      await waitShowcaseIdle(page);

      await swipeDown();
      await expect(sections.nth(1)).toHaveClass(/showcase-section--active/, { timeout: 3000 });
      await waitShowcaseIdle(page);
      await readText(page, sections.nth(1), box, -1, swipeDown);
      await expect(box.locator('.showcase-text__paragraph').first()).toBeInViewport();

      await swipeDown();
      await expect(sections.nth(0)).toHaveClass(/showcase-section--active/, { timeout: 3000 });
    });

    test('a flick keeps the long text moving after the finger lifts (native inertia)', async ({
      page,
      browserName,
    }) => {
      test.skip(browserName !== 'chromium', 'touch via CDP');
      const cdp = await page.context().newCDPSession(page);
      const touch = (type: string, y: number | null, timestamp: number) =>
        cdp.send('Input.dispatchTouchEvent', {
          type: type as 'touchStart' | 'touchMove' | 'touchEnd',
          touchPoints: y === null ? [] : [{ x: 195, y }],
          timestamp,
        });
      const nextT0 = touchClock();
      const { sections, box } = await openLongText(page, async () => {
        const t0 = nextT0();
        await touch('touchStart', 600, t0);
        await touch('touchMove', 300, t0 + 0.05);
        await touch('touchEnd', null, t0 + 0.35);
      });

      // Peteleco de 100 px em 32 ms (`timestamp` do CDP): o dedo sai em movimento.
      const t0 = nextT0();
      await touch('touchStart', 500, t0);
      await touch('touchMove', 450, t0 + 0.016);
      await touch('touchMove', 400, t0 + 0.032);
      await touch('touchEnd', null, t0 + 0.04);

      // Com a inércia do navegador, a caixa anda bem mais que o dedo, e a seção não troca.
      await expect.poll(async () => (await scrollState(box)).top).toBeGreaterThan(200);
      await expect(sections.nth(1)).toHaveClass(/showcase-section--active/);
    });
  });
});

/**
 * #371 — teclado com o foco no `.showcase-layout`: seta para baixo/direita, PageDown e espaço avançam;
 * seta para cima/esquerda, PageUp e Shift+espaço voltam. O texto longo rola antes, como a roda (#370).
 * Sem efeito com `prefers-reduced-motion` (rolagem nativa) nem com Alt/Ctrl/Meta.
 */
test.describe('Showcase keyboard navigation (#371)', () => {
  test.use({ viewport: { width: 1280, height: 720 } });

  /** Abre o case com animação e põe o foco na raiz do Showcase, já com a navegação ligada. */
  async function openFocused(page: Page, path: string) {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto(path);
    await waitShowcaseBound(page);
    const layout = page.locator('.showcase-layout');
    await layout.focus();
    await expect(layout).toBeFocused();
    return { layout, sections: page.locator('.showcase-section') };
  }

  /** A seção `index` é a ativa e a única visível: as outras ficam fora da árvore de acessibilidade. */
  async function expectActive(page: Page, index: number) {
    const sections = page.locator('.showcase-section');
    await expect(sections.nth(index)).toHaveClass(/showcase-section--active/, { timeout: 3000 });
    await waitShowcaseIdle(page);
    await expect(page.locator('.showcase-section--active')).toHaveCount(1);
    await expect(sections.nth(index)).toBeVisible();
    const total = await sections.count();
    for (let other = 0; other < total; other++) {
      if (other !== index) {
        await expect(sections.nth(other)).toBeHidden();
      }
    }
  }

  test('next and previous keys walk the sections and reach the text after the first one', async ({
    page,
  }) => {
    test.slow();
    const { layout, sections } = await openFocused(page, '/showcase/a-leste');
    await expect(sections).toHaveCount(4);

    await page.keyboard.press('ArrowDown');
    await expectActive(page, 1);
    // O texto depois da primeira seção chega a quem usa teclado, e o foco continua na raiz.
    await expect(page.getByText('Texto de exemplo do case (fixture da #348).')).toBeVisible();
    await expect(sections.nth(1).locator('.showcase-text__paragraph').first()).toBeInViewport();
    await expect(layout).toBeFocused();

    for (const [key, index] of [
      ['ArrowRight', 2],
      ['PageDown', 3],
      ['ArrowUp', 2],
      ['ArrowLeft', 1],
      ['PageUp', 0],
      ['Space', 1],
      ['Shift+Space', 0],
    ] as const) {
      await page.keyboard.press(key);
      await expectActive(page, index);
    }
    await expect(layout).toBeFocused();
  });

  test('the keys scroll a long text first, then change section at its end', async ({ page }) => {
    test.slow();
    const { sections } = await openFocused(page, '/showcase/fylhas-do-dragao');
    await expect(sections).toHaveCount(3);
    await page.keyboard.press('PageDown');
    await expectActive(page, 1);

    const box = sections.nth(1).locator('.showcase-text');
    const scrollTop = () => box.evaluate((el) => el.scrollTop);
    const scrollMax = () => box.evaluate((el) => el.scrollHeight - el.clientHeight);
    expect(await scrollTop()).toBe(0);
    expect(await scrollMax()).toBeGreaterThan(200);

    // Uma seta rola um pouco, sem trocar de seção.
    await page.keyboard.press('ArrowDown');
    await expect.poll(scrollTop).toBeGreaterThan(0);
    expect(await scrollTop()).toBeLessThan(100);
    await expect(sections.nth(1)).toHaveClass(/showcase-section--active/);

    // PageDown até o fim do texto: a seção continua a do texto.
    for (let count = 0; (await scrollTop()) < (await scrollMax()) - 1; count++) {
      expect(count).toBeLessThan(40);
      await page.keyboard.press('PageDown');
      await expect(sections.nth(1)).toHaveClass(/showcase-section--active/);
    }
    await expect(box.locator('.showcase-text__paragraph').last()).toBeInViewport();

    // No fim, a próxima tecla troca de seção.
    await page.keyboard.press('Space');
    await expectActive(page, 2);

    // Voltando: chega ao texto (no fim), sobe até o início e só então volta à capa.
    await page.keyboard.press('ArrowUp');
    await expectActive(page, 1);
    for (let count = 0; (await scrollTop()) > 1; count++) {
      expect(count).toBeLessThan(40);
      await page.keyboard.press('Shift+Space');
      await expect(sections.nth(1)).toHaveClass(/showcase-section--active/);
    }
    await page.keyboard.press('PageUp');
    await expectActive(page, 0);
  });

  test('keys with Alt, Ctrl or Meta (and Shift+arrows) are left alone', async ({ page }) => {
    const { layout, sections } = await openFocused(page, '/showcase/a-leste');

    /** Dispara o `keydown` na raiz focada e diz se o Showcase cancelou o default. */
    const defaultPrevented = (init: {
      key: string;
      altKey?: boolean;
      ctrlKey?: boolean;
      metaKey?: boolean;
      shiftKey?: boolean;
    }) =>
      layout.evaluate((el, eventInit) => {
        const event = new KeyboardEvent('keydown', {
          bubbles: true,
          cancelable: true,
          ...eventInit,
        });
        el.dispatchEvent(event);
        return event.defaultPrevented;
      }, init);

    for (const init of [
      { key: 'ArrowDown', altKey: true },
      { key: 'ArrowDown', ctrlKey: true },
      { key: 'PageDown', metaKey: true },
      { key: ' ', ctrlKey: true },
      { key: 'ArrowDown', shiftKey: true },
      { key: 'Tab' },
    ]) {
      expect(await defaultPrevented(init), JSON.stringify(init)).toBe(false);
    }
    // Dois quadros: a troca de seção, se saísse, já teria começado.
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    );
    await expect(sections.nth(0)).toHaveClass(/showcase-section--active/);
    await expect(layout).not.toHaveAttribute('data-showcase-animating', 'true');

    // A mesma tecla sem modificador navega, e só ela tem o default cancelado.
    expect(await defaultPrevented({ key: 'ArrowDown' })).toBe(true);
    await expectActive(page, 1);
  });

  test('a held key does not scroll the incoming text while the section animates', async ({
    page,
  }) => {
    const { layout, sections } = await openFocused(page, '/showcase/fylhas-do-dragao');
    await expect(sections).toHaveCount(3);
    const box = sections.nth(1).locator('.showcase-text');
    expect(await box.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeGreaterThan(200);

    // PageDown segurado na capa (mídia): o primeiro `keydown` troca de seção, e as repetições
    // (`repeat: true`, uma por quadro) chegam enquanto o texto longo ainda entra.
    const burst = await layout.evaluate(async (el) => {
      const text = el.querySelectorAll('.showcase-section')[1].querySelector('.showcase-text');
      const press = (repeat: boolean) =>
        el.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'PageDown', repeat, bubbles: true, cancelable: true })
        );
      press(false);
      let repeats = 0;
      let maxScrollTop = 0;
      while (el.dataset.showcaseAnimating === 'true' && repeats < 600) {
        press(true);
        repeats++;
        maxScrollTop = Math.max(maxScrollTop, text?.scrollTop ?? -1);
        await new Promise((resolve) => requestAnimationFrame(resolve));
      }
      return { repeats, maxScrollTop };
    });
    // Uma repetição já basta: a primeira sai junto com o PageDown, com a animação ligada.
    // Contar quadros dependeria do ritmo da máquina (#504).
    expect(burst.repeats).toBeGreaterThan(0);
    expect(burst.maxScrollTop).toBe(0);
    await expectActive(page, 1);
    expect(await box.evaluate((el) => el.scrollTop)).toBe(0);

    // Com a animação no fim, a repetição volta a rolar o texto (e não troca de seção).
    await layout.evaluate((el) =>
      el.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'PageDown',
          repeat: true,
          bubbles: true,
          cancelable: true,
        })
      )
    );
    await expect.poll(() => box.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    await expect(sections.nth(1)).toHaveClass(/showcase-section--active/);
  });

  test('with reduced motion, the keys keep the native scroll', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/showcase/a-leste');
    const layout = page.locator('.showcase-layout');
    await layout.focus();
    await expect(layout).toBeFocused();
    await expect(layout).not.toHaveAttribute('data-showcase-bound', 'true');

    await page.keyboard.press('PageDown');
    // A raiz rolou de forma nativa, sem troca de seção animada.
    await expect.poll(() => layout.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    await expect(layout).not.toHaveAttribute('data-showcase-animating', 'true');
    await expect(page.locator('.showcase-section--active')).toHaveCount(1);
    await expect(page.locator('.showcase-section').first()).toHaveClass(/showcase-section--active/);
  });
});

/**
 * #391 (decisão do dono de 12/11/2026, sobre a caixa de ponta a ponta do #357): a mídia cobre a tela
 * quando o corte fica em até 15% (`SHOWCASE_COVER_MAX_CROP`, 10% até a #528); senão fica contida,
 * inteira e centralizada. O fixture serve um PNG 8×8 para toda imagem do R2; para langart (1920×1080 no
 * catálogo) a spec serve um PNG 16:9, para o corte medido ser o de verdade. Mede o retângulo pintado.
 */
test.describe('Showcase media fit (#391)', () => {
  const PNG_16x9 = readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), 'fixtures/r2-image-16x9.png')
  );

  async function serveLangart16x9(page: Page) {
    await page.route(/\/showcase\/langart\.(png|webp|avif)$/, (route) =>
      route.fulfill({ status: 200, contentType: 'image/png', body: PNG_16x9 })
    );
  }

  /** O `img` da mídia ativa, já carregado e com o enquadramento decidido. */
  async function activeImage(page: Page, fit: 'cover' | 'contain') {
    const box = page.locator('.showcase-section--active .showcase-media');
    await expect(box).toHaveAttribute('data-fit', fit);
    const img = box.locator('img');
    await expect(img).toHaveAttribute('data-loaded', 'true');
    await expect(img).toHaveCSS('object-fit', fit);
    return img;
  }

  async function paintedRect(img: Locator) {
    return img.evaluate((el: HTMLImageElement) => {
      const box = el.getBoundingClientRect();
      const fit = getComputedStyle(el).objectFit;
      const scale =
        fit === 'contain'
          ? Math.min(box.width / el.naturalWidth, box.height / el.naturalHeight)
          : Math.max(box.width / el.naturalWidth, box.height / el.naturalHeight);
      const width = el.naturalWidth * scale;
      const height = el.naturalHeight * scale;
      const left = box.left + (box.width - width) / 2;
      const top = box.top + (box.height - height) / 2;
      return {
        left,
        top,
        width,
        height,
        right: left + width,
        bottom: top + height,
        natural: el.naturalWidth / el.naturalHeight,
      };
    });
  }

  for (const reducedMotion of ['no-preference', 'reduce'] as const) {
    test.describe(`(${reducedMotion})`, () => {
      test.beforeEach(async ({ page }) => {
        await page.emulateMedia({ reducedMotion });
        await serveLangart16x9(page);
      });

      test('a 16:9 media covers exactly a 1920×1080 screen', async ({ page }) => {
        await page.setViewportSize({ width: 1920, height: 1080 });
        await page.goto('/showcase/langart');
        const rect = await paintedRect(await activeImage(page, 'cover'));
        // A rota pegou: o arquivo servido é 16:9, não o PNG 8×8 do fixture.
        expect(rect.natural).toBeCloseTo(16 / 9, 3);
        expect(Math.abs(rect.left)).toBeLessThanOrEqual(1);
        expect(Math.abs(rect.top)).toBeLessThanOrEqual(1);
        expect(Math.abs(rect.right - 1920)).toBeLessThanOrEqual(1);
        expect(Math.abs(rect.bottom - 1080)).toBeLessThanOrEqual(1);
      });

      test('a square media stays contained and centred on 1920×1080', async ({ page }) => {
        await page.setViewportSize({ width: 1920, height: 1080 });
        await page.goto('/showcase/catarine-camargo');
        const rect = await paintedRect(await activeImage(page, 'contain'));
        expect(rect.width).toBeCloseTo(1080, 0);
        expect(rect.height).toBeCloseTo(1080, 0);
        expect(rect.left).toBeCloseTo(420, 0);
        expect(rect.top).toBeCloseTo(0, 0);
      });

      test('on 1280×657, 16:9 covers with a small crop and the square stays contained', async ({
        page,
      }) => {
        await page.setViewportSize({ width: 1280, height: 657 });
        await page.goto('/showcase/langart');
        const cover = await paintedRect(await activeImage(page, 'cover'));
        expect(cover.width).toBeCloseTo(1280, 0);
        expect(cover.height).toBeCloseTo(720, 0);
        expect(cover.left).toBeLessThanOrEqual(0.5);
        expect(cover.top).toBeLessThanOrEqual(0.5);
        expect(cover.right).toBeGreaterThanOrEqual(1279.5);
        expect(cover.bottom).toBeGreaterThanOrEqual(656.5);
        // Corte de no máximo 15% da mídia.
        expect(1 - 657 / cover.height).toBeLessThanOrEqual(0.15);

        await page.goto('/showcase/catarine-camargo');
        const contain = await paintedRect(await activeImage(page, 'contain'));
        expect(contain.width).toBeCloseTo(657, 0);
        expect(contain.left).toBeCloseTo(311.5, 0);
      });

      test('on a phone, the 16:9 media is contained, full width and centred', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await page.goto('/showcase/langart');
        const rect = await paintedRect(await activeImage(page, 'contain'));
        expect(rect.left).toBeCloseTo(0, 0);
        expect(rect.right).toBeCloseTo(390, 0);
        expect(rect.top).toBeGreaterThanOrEqual(0);
        expect(rect.bottom).toBeLessThanOrEqual(844);
        expect(rect.top).toBeCloseTo(844 - rect.bottom, 0);
      });

      test('resizing the window switches cover to contain without reloading', async ({ page }) => {
        await page.setViewportSize({ width: 1920, height: 1080 });
        await page.goto('/showcase/langart');
        await activeImage(page, 'cover');
        await page.setViewportSize({ width: 390, height: 844 });
        const rect = await paintedRect(await activeImage(page, 'contain'));
        expect(rect.right).toBeCloseTo(390, 0);
      });
    });
  }

  test('the floating controls stay on top of a media that covers the screen', async ({ page }) => {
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
    await activeImage(page, 'cover');

    const controls = [
      '#return-button',
      '#nav-trigger',
      '[data-locale-switch]',
      '[data-music-toggle]',
    ];
    for (const selector of controls) {
      const control = page.locator(selector);
      await expect(control).toBeVisible();
      const box = await control.boundingBox();
      expect(box, selector).toBeTruthy();
      const onTop = await control.evaluate(
        (el, point) => {
          const hit = document.elementFromPoint(point.x, point.y);
          return hit !== null && el.contains(hit);
        },
        { x: (box?.x ?? 0) + (box?.width ?? 0) / 2, y: (box?.y ?? 0) + (box?.height ?? 0) / 2 }
      );
      expect(onTop, selector).toBe(true);
    }
  });
});
