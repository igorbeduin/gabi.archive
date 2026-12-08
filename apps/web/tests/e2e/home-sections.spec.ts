import fs from 'node:fs/promises';
import path from 'node:path';
import { openHomeMenu, settleHome } from './fixtures/settle';
import { expect, test } from './fixtures/test';

const OUTPUT_DIR = path.resolve(process.cwd(), 'test-results/home-sections');

const VIEWPORTS = [
  { name: 'design-1280', width: 1280, height: 720 },
  { name: 'fullhd-1920', width: 1920, height: 1080 },
  { name: 'qhd-2560', width: 2560, height: 1440 },
  { name: 'mobile-390', width: 390, height: 844 },
] as const;

test.describe('Home section layout', () => {
  test('collage, hint and menu stack as the Figma frame (#352)', async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.addInitScript(() => {
      localStorage.setItem('gabi-debug', '0');
    });
    await page.goto('/');
    await settleHome(page);
    // A dica e o menu aparecem no estado "menu", depois de um gesto (#705).
    await openHomeMenu(page);

    const metrics = await page.evaluate(() => {
      const stageSection = document.querySelector<HTMLElement>('[data-home-section="stage"]');
      const hint = document.querySelector<HTMLElement>('[data-home-section="hint"]');
      const nav = document.querySelector<HTMLElement>('[data-home-section="nav"]');
      if (!stageSection || !hint || !nav) {
        return null;
      }
      const stageBox = stageSection.getBoundingClientRect();
      const hintBox = hint.getBoundingClientRect();
      const navBox = nav.getBoundingClientRect();
      return {
        stage: {
          width: stageBox.width,
          height: stageBox.height,
          left: stageBox.left,
          top: stageBox.top,
          bottom: stageBox.bottom,
        },
        hintCentered: Math.abs(hintBox.left + hintBox.width / 2 - window.innerWidth / 2) < 8,
        navCentered: Math.abs(navBox.left + navBox.width / 2 - window.innerWidth / 2) < 8,
        hintTop: hintBox.top,
        navTop: navBox.top,
        navBottom: navBox.bottom,
        hintBottom: hintBox.bottom,
      };
    });

    expect(metrics).not.toBeNull();
    // O quadro do Figma (colagem de 0 a 866, dica até 938, menu até 1080) a 0,85 da tela e
    // centrado no estado "menu" (#705, decisão do dono; na #769 ocupava a tela inteira).
    const k = 0.85;
    expect(metrics?.stage.width).toBeCloseTo(1920 * k, 0);
    expect(metrics?.stage.height).toBeCloseTo(866 * k, 0);
    expect(metrics?.stage.left).toBeCloseTo(960 - 960 * k, 0);
    expect(metrics?.stage.top).toBeCloseTo(540 - 540 * k, 0);
    expect(metrics?.hintCentered).toBe(true);
    expect(metrics?.navCentered).toBe(true);
    expect(metrics?.hintTop).toBeCloseTo(metrics?.stage.bottom ?? 0, 1);
    expect(metrics?.navTop).toBeCloseTo(metrics?.hintBottom ?? 0, 1);
    expect(metrics?.navBottom).toBeCloseTo(540 + 540 * k, 0);
  });

  test('section drag handles appear only in debug', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('gabi-debug', '0');
    });
    await page.goto('/');
    await settleHome(page);
    await expect(page.locator('[data-home-section-drag]')).toHaveCount(3);
    await expect(page.locator('[data-home-section="hint"] [data-home-section-drag]')).toBeHidden();

    await page.locator('#home-debug-toggle').click();
    await expect(page.locator('#home-container')).toHaveAttribute('data-debug-active', 'true');
    await expect(page.locator('[data-home-section="hint"] [data-home-section-drag]')).toBeVisible();
    await expect(page.locator('[data-home-section="nav"] [data-home-section-bg]')).toBeVisible();
  });

  for (const viewport of VIEWPORTS) {
    test(`screenshot ${viewport.name}`, async ({ page }) => {
      test.setTimeout(30_000);
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.addInitScript(() => {
        localStorage.setItem('gabi-debug', '1');
      });
      await page.goto('/');
      await settleHome(page);
      await fs.mkdir(OUTPUT_DIR, { recursive: true });
      await page.screenshot({
        path: path.join(OUTPUT_DIR, `${viewport.name}.png`),
        fullPage: false,
      });
    });
  }
});
