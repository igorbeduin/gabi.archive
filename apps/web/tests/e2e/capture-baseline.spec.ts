import fs from 'node:fs/promises';
import path from 'node:path';
import { armAttributePulse, settlePage, settleScrollTweens } from './fixtures/settle';
import { expect, test } from './fixtures/test';

/**
 * Captura o estado renderizado de cada rota para comparação com os mockups do
 * Illustrator (`assets/portfolio/`). Não é um teste de regressão: não afirma
 * nada, só produz as imagens que alimentam a auditoria visual da Milestone 6.
 *
 * O destino é configurável por `BASELINE_DIR` justamente para não repetir o
 * caminho absoluto cravado em `scripts/optimize-assets.js` (item 7.22 do hub).
 */
const OUTPUT_DIR = process.env.BASELINE_DIR
  ? path.resolve(process.env.BASELINE_DIR)
  : path.resolve(process.cwd(), 'test-results/baseline');

// Mesma proporção dos mockups (1024x576, 16:9).
const VIEWPORT = { width: 1024, height: 576 };

test.use({ viewport: VIEWPORT });

async function shoot(page: import('@playwright/test').Page, name: string, fullPage = false) {
  await fs.mkdir(OUTPUT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(OUTPUT_DIR, `${name}.png`), fullPage });
}

const drawer = (page: import('@playwright/test').Page) => page.locator('#nav-drawer');

/** Abre o menu e espera o tween de abertura do GSAP terminar (opacidade 1). */
async function openMenu(page: import('@playwright/test').Page) {
  await page.locator('#nav-trigger').click();
  await expect(drawer(page)).toHaveCSS('opacity', '1');
}

/** Fecha o menu: o `onComplete` do tween de fechar tira o `is-open`. */
async function closeMenu(page: import('@playwright/test').Page) {
  await page.locator('#nav-trigger').click();
  await expect(drawer(page)).not.toHaveClass(/is-open/);
}

test.describe('Captura da baseline visual', () => {
  // Desktop mockup frames only — skip when cross-browser projects (7.19) run.
  test.beforeEach(({ browserName }) => {
    test.skip(browserName !== 'chromium', 'baseline visual — Chromium desktop only');
  });

  test('home: estado inicial', async ({ page }) => {
    // A flor não aparece na Home (correção do item M6-01/7.16 — nenhuma
    // prancha do mockup mostra o menu ativo aqui, diferente de About/Branding).
    await page.goto('/');
    await settlePage(page);
    await shoot(page, '01-home-boas-vindas');
  });

  test('home: segunda seção após o scroll', async ({ page }) => {
    await page.goto('/');
    await settlePage(page);

    // O wheel liga o scroll para baixo e, parado, a Home volta ao repouso (IDLE_MS); a captura sai
    // com os tweens de volta (tilt, rotação, chaveiro) já assentados. O pulso `true` → `false` é
    // observado na página, armado antes do wheel: num runner lento, o `true` pode durar menos que
    // o intervalo de leitura de um `expect` (#329).
    const scrollPulse = await armAttributePulse(page, '#home-container', 'data-scrolling-down');
    await page.mouse.move(VIEWPORT.width / 2, VIEWPORT.height / 2);
    await page.mouse.wheel(0, 400);
    await scrollPulse();
    await settleScrollTweens(page);

    await shoot(page, '02-home-demonstracao-scroll');
  });

  test('about me', async ({ page }) => {
    await page.goto('/about');
    await settlePage(page);
    await shoot(page, '03-about-me-institucional');

    await openMenu(page);
    await shoot(page, '04-demonstracao-menu-ativo-about-me');
  });

  test('archive', async ({ page }) => {
    await page.goto('/archive');
    await settlePage(page);
    await shoot(page, '05-archive-galeria');

    await openMenu(page);
    await shoot(page, '06-archive-menu-ativo');

    // Fecha o menu antes do hover para não sobrepor o tooltip.
    await closeMenu(page);

    const firstItem = page.locator('.archive-item').first();
    await firstItem.hover();
    // O tooltip aparece por opacidade (transição CSS), não por display.
    await expect(firstItem.locator('.archive-item__tooltip')).toHaveCSS('opacity', '1');
    await shoot(page, '07-archive-detalhe-tooltip');
  });

  test('branding: repouso, menu e hover', async ({ page }) => {
    await page.goto('/branding');
    await settlePage(page);
    await shoot(page, '08-branding-lista-projetos');

    await openMenu(page);
    await shoot(page, '09-demonstracao-menu-ativo-branding');

    await closeMenu(page);

    await page.locator('.video-hover-trigger').first().hover();
    // O vídeo de fundo do hover entra com um tween do GSAP até opacidade 1.
    await expect(page.locator('#global-bg-video')).toHaveCSS('opacity', '1');
    await shoot(page, '10-branding-interacao-hover');
  });

  test('trabalhos selecionados', async ({ page }) => {
    await page.goto('/trabalhos');
    await settlePage(page);
    await shoot(page, '12-trabalhos-selecionados-lista');
  });

  test('showcase', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto('/showcase/leticia-piercer');
    await settlePage(page);
    await shoot(page, '11a-destaque-primeira-dobra');

    // Seções de viewport via Observer — wheel avança a mídia ativa. Só com o Observer ligado
    // (#190): a 1ª seção já vem ativa do SSR, e um wheel antes disso se perde.
    await expect(page.locator('.showcase-layout')).toHaveAttribute('data-showcase-bound', 'true');
    await page.evaluate(() => {
      window.dispatchEvent(
        new WheelEvent('wheel', { deltaY: 120, bubbles: true, cancelable: true })
      );
    });
    // O wheel é processado no quadro seguinte (#202): primeiro a seção nova ativa, depois o fim da
    // animação (`data-showcase-animating`), para a captura não sair no meio da transição.
    await expect(page.locator('.showcase-section').nth(1)).toHaveClass(/showcase-section--active/);
    await expect(page.locator('.showcase-layout')).not.toHaveAttribute(
      'data-showcase-animating',
      'true'
    );
    await shoot(page, '11b-destaque-primeira-midia');

    await page.evaluate(() => {
      window.dispatchEvent(
        new WheelEvent('wheel', { deltaY: 120, bubbles: true, cancelable: true })
      );
    });
    await expect(page.locator('.showcase-section').nth(2)).toHaveClass(/showcase-section--active/);
    await expect(page.locator('.showcase-layout')).not.toHaveAttribute(
      'data-showcase-animating',
      'true'
    );
    await shoot(page, '11c-destaque-midia-intermediaria');
  });

  // Páginas 16 e 17 do portfólio (#627): a composição girada em preto puro, no tamanho dos mockups e
  // no quadro inteiro do PDF (1920 × 1080), em repouso, com o 1º link em destaque e com o menu aberto.
  test('contato', async ({ page }) => {
    await page.goto('/contato');
    await settlePage(page);
    await shoot(page, '14a-contato-dark-mode');

    await openMenu(page);
    await shoot(page, '14-contato-dark-mode-menu-ativo');

    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto('/contato');
    await settlePage(page);
    await shoot(page, '14b-contato-pagina-16-1920');
    await page.locator('.contato-card__link').first().hover();
    await shoot(page, '14c-contato-pagina-17-link-em-destaque-1920');
  });
});
