import fs from 'node:fs/promises';
import path from 'node:path';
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

/**
 * A Home e o Showcase animam na entrada; o resto tem GIF e fonte customizada.
 * Esperar a rede ociosa não basta porque o GSAP roda depois do load.
 */
async function settle(page: import('@playwright/test').Page) {
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(1200);
}

async function shoot(page: import('@playwright/test').Page, name: string, fullPage = false) {
  await fs.mkdir(OUTPUT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(OUTPUT_DIR, `${name}.png`), fullPage });
}

async function openMenu(page: import('@playwright/test').Page) {
  await page.locator('#nav-trigger').click();
  await page.waitForTimeout(600);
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
    await settle(page);
    await shoot(page, '01-home-boas-vindas');
  });

  test('home: segunda seção após o scroll', async ({ page }) => {
    await page.goto('/');
    await settle(page);

    await page.mouse.move(VIEWPORT.width / 2, VIEWPORT.height / 2);
    await page.mouse.wheel(0, 400);
    await page.waitForTimeout(1500);

    await shoot(page, '02-home-demonstracao-scroll');
  });

  test('about me', async ({ page }) => {
    await page.goto('/about');
    await settle(page);
    await shoot(page, '03-about-me-institucional');

    await openMenu(page);
    await shoot(page, '04-demonstracao-menu-ativo-about-me');
  });

  test('archive', async ({ page }) => {
    await page.goto('/archive');
    await settle(page);
    await shoot(page, '05-archive-galeria');

    await openMenu(page);
    await shoot(page, '06-archive-menu-ativo');

    // Fecha o menu antes do hover para não sobrepor o tooltip.
    await page.locator('#nav-trigger').click();
    await page.waitForTimeout(500);

    const firstItem = page.locator('.archive-item').first();
    await firstItem.hover({ force: true });
    await page.waitForTimeout(600);
    await shoot(page, '07-archive-detalhe-tooltip');
  });

  test('branding: repouso, menu e hover', async ({ page }) => {
    await page.goto('/branding');
    await settle(page);
    await shoot(page, '08-branding-lista-projetos');

    await openMenu(page);
    await shoot(page, '09-demonstracao-menu-ativo-branding');

    await page.locator('#nav-trigger').click();
    await page.waitForTimeout(500);

    await page.locator('.video-hover-trigger').first().hover();
    await page.waitForTimeout(1000);
    await shoot(page, '10-branding-interacao-hover');
  });

  test('trabalhos selecionados', async ({ page }) => {
    await page.goto('/trabalhos');
    await settle(page);
    await shoot(page, '12-trabalhos-selecionados-lista');
  });

  test('showcase', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto('/showcase/leticia-piercer');
    await settle(page);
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

  test('contato', async ({ page }) => {
    await page.goto('/contato');
    await settle(page);
    await shoot(page, '14a-contato-dark-mode');

    await openMenu(page);
    await shoot(page, '14-contato-dark-mode-menu-ativo');
  });
});
