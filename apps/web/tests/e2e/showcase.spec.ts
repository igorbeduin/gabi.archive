import { expect, test } from './fixtures/test';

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
 * #357 (decisão do dono de 12/11/2026) — mídia de ponta a ponta: sem margem lateral, ocupando a
 * largura toda; mais alta que a tela na largura toda, fica contida na altura, centralizada e sem
 * corte. A mídia do fixture é um PNG quadrado: numa tela estreita ela encosta nas laterais, numa
 * tela larga encosta em cima e embaixo. Mede o retângulo pintado (`object-fit: contain`).
 */
test.describe('Showcase edge-to-edge media (#357)', () => {
  async function paintedRect(page: import('@playwright/test').Page) {
    const img = page.locator('.showcase-section--active .showcase-media__image img');
    await expect(img).toHaveAttribute('data-loaded', 'true');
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
      return { left, top, right: left + width, bottom: top + height };
    });
  }

  for (const reducedMotion of ['no-preference', 'reduce'] as const) {
    test(`fills the width on a narrow screen and the height on a wide one (${reducedMotion})`, async ({
      page,
    }) => {
      await page.emulateMedia({ reducedMotion });

      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto('/showcase/leticia-piercer');
      const narrow = await paintedRect(page);
      expect(narrow.left).toBeCloseTo(0, 0);
      expect(narrow.right).toBeCloseTo(390, 0);
      expect(narrow.top).toBeGreaterThanOrEqual(0);
      expect(narrow.bottom).toBeLessThanOrEqual(844);
      // Centralizada na altura.
      expect(narrow.top).toBeCloseTo(844 - narrow.bottom, 0);

      await page.setViewportSize({ width: 1280, height: 720 });
      await page.goto('/showcase/leticia-piercer');
      const wide = await paintedRect(page);
      expect(wide.top).toBeCloseTo(0, 0);
      expect(wide.bottom).toBeCloseTo(720, 0);
      // Sem corte e centralizada na largura.
      expect(wide.left).toBeGreaterThanOrEqual(0);
      expect(wide.right).toBeLessThanOrEqual(1280);
      expect(wide.left).toBeCloseTo(1280 - wide.right, 0);
    });
  }
});
