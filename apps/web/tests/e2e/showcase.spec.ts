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
