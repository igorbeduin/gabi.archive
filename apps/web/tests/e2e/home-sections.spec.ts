import fs from 'node:fs/promises';
import path from 'node:path';
import { expect, test } from '@playwright/test';

const OUTPUT_DIR = path.resolve(process.cwd(), 'test-results/home-sections');

const VIEWPORTS = [
  { name: 'design-1280', width: 1280, height: 720 },
  { name: 'fullhd-1920', width: 1920, height: 1080 },
  { name: 'qhd-2560', width: 2560, height: 1440 },
  { name: 'mobile-390', width: 390, height: 844 },
] as const;

async function settle(page: import('@playwright/test').Page) {
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(400);
}

test.describe('Home section layout', () => {
  test('collage stage is a centered frame, not inset 0 on the viewport', async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.addInitScript(() => {
      localStorage.setItem('gabi-debug', '0');
    });
    await page.goto('/');
    await settle(page);

    const metrics = await page.evaluate(() => {
      const stageSection = document.querySelector<HTMLElement>('[data-home-section="stage"]');
      const stage = document.getElementById('home-collage-stage');
      const hint = document.querySelector<HTMLElement>('[data-home-section="hint"]');
      const nav = document.querySelector<HTMLElement>('[data-home-section="nav"]');
      if (!stageSection || !stage || !hint || !nav) {
        return null;
      }
      const stageBox = stageSection.getBoundingClientRect();
      const hintBox = hint.getBoundingClientRect();
      const navBox = nav.getBoundingClientRect();
      return {
        viewport: { w: window.innerWidth, h: window.innerHeight },
        stage: {
          width: stageBox.width,
          height: stageBox.height,
          left: stageBox.left,
          top: stageBox.top,
        },
        hintCentered: Math.abs(hintBox.left + hintBox.width / 2 - window.innerWidth / 2) < 8,
        navCentered: Math.abs(navBox.left + navBox.width / 2 - window.innerWidth / 2) < 8,
        navBelowStage: navBox.top >= stageBox.bottom - 1,
        hintBelowStage: hintBox.top >= stageBox.bottom - 1,
        insetFullBleed:
          stageBox.width >= window.innerWidth - 2 && stageBox.height >= window.innerHeight - 2,
      };
    });

    expect(metrics).not.toBeNull();
    expect(metrics?.insetFullBleed).toBe(false);
    expect(metrics?.stage.width).toBeLessThan(1920);
    expect(metrics?.stage.height).toBeLessThan(1080);
    expect(metrics?.stage.left).toBeGreaterThan(50);
    expect(metrics?.hintCentered).toBe(true);
    expect(metrics?.navCentered).toBe(true);
    expect(metrics?.hintBelowStage).toBe(true);
    expect(metrics?.navBelowStage).toBe(true);
  });

  test('1280×720 keeps the footer nav fully inside the viewport', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.addInitScript(() => {
      localStorage.setItem('gabi-debug', '0');
    });
    await page.goto('/');
    await settle(page);

    const metrics = await page.evaluate(() => {
      const stage = document.querySelector<HTMLElement>('[data-home-section="stage"]');
      const hint = document.querySelector<HTMLElement>('[data-home-section="hint"]');
      const nav = document.querySelector<HTMLElement>('[data-home-section="nav"]');
      const fit = document.querySelector<HTMLElement>('[data-home-fit]');
      const links = [...document.querySelectorAll<HTMLAnchorElement>('.collage__nav a')];
      if (!stage || !hint || !nav || !fit || links.length === 0) {
        return null;
      }
      const navBox = nav.getBoundingClientRect();
      const hintBox = hint.getBoundingClientRect();
      const stageBox = stage.getBoundingClientRect();
      const linkBoxes = links.map((link) => {
        const box = link.getBoundingClientRect();
        return { top: box.top, bottom: box.bottom, height: box.height };
      });
      return {
        scale: Number.parseFloat(fit.dataset.homeFitScale ?? ''),
        navTop: navBox.top,
        navBottom: navBox.bottom,
        navHeight: navBox.height,
        linkTop: Math.min(...linkBoxes.map((box) => box.top)),
        linkBottom: Math.max(...linkBoxes.map((box) => box.bottom)),
        hintVisible: hintBox.bottom > 0 && hintBox.top < window.innerHeight,
        stageVisible: stageBox.bottom > 0 && stageBox.top < window.innerHeight,
        viewportH: window.innerHeight,
      };
    });

    expect(metrics).not.toBeNull();
    expect(metrics?.scale).toBeGreaterThan(0.7);
    expect(metrics?.scale).toBeLessThan(1);
    expect(metrics?.navHeight).toBeGreaterThan(40);
    expect(metrics?.navTop).toBeGreaterThanOrEqual(0);
    expect(metrics?.navBottom).toBeLessThanOrEqual((metrics?.viewportH ?? 0) + 1);
    expect(metrics?.linkTop).toBeGreaterThanOrEqual(0);
    expect(metrics?.linkBottom).toBeLessThanOrEqual((metrics?.viewportH ?? 0) + 1);
    expect(metrics?.hintVisible).toBe(true);
    expect(metrics?.stageVisible).toBe(true);
    await expect(page.locator('.collage__nav a[href="/about"]')).toBeVisible();
  });

  test('section drag handles appear only in debug', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('gabi-debug', '0');
    });
    await page.goto('/');
    await settle(page);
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
      await settle(page);
      await fs.mkdir(OUTPUT_DIR, { recursive: true });
      await page.screenshot({
        path: path.join(OUTPUT_DIR, `${viewport.name}.png`),
        fullPage: false,
      });
    });
  }
});
