import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';

const manifestPath = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../../packages/catalog/db/colagens.manifest.json'
);

type ColagensManifestFile = {
  order: string[];
  items: Record<string, { id: string }>;
};

const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as ColagensManifestFile;
const pieceIds = manifest.order;

test.describe('Colagens playground', () => {
  test('renders catalog pieces from the media base, not Home leftovers', async ({ page }) => {
    await page.goto('/colagens');

    await expect(page.locator('body')).toHaveAttribute('data-bg-color', 'light');
    await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(242, 242, 242)');
    await expect(page.locator('.colagens__board')).toHaveCSS('border-radius', '0px');
    await expect(page.locator('.colagens__backdrop')).toBeVisible();
    const boardBox = await page.locator('.colagens__board').boundingBox();
    expect(boardBox).toBeTruthy();
    expect(Math.abs((boardBox?.width ?? 0) - (boardBox?.height ?? 0))).toBeLessThan(2);
    await expect(page.locator('h1.visually-hidden')).toHaveText('Colagens');
    await expect(page.locator('.colagens__board [data-colagens-piece]')).toHaveCount(
      pieceIds.length
    );
    await expect(page.locator('[data-collage-edit-toggle]')).toHaveCount(0);
    await expect(page.locator('[data-colagens-rotate]')).toHaveCount(pieceIds.length);
    await expect(page.locator('[data-colagens-scale]')).toHaveCount(pieceIds.length);
    await expect(page.locator('.colagens__hint')).toHaveText(
      '(° ｡ * Arraste as peças, gire e coloque por cima * ｡ °)'
    );
    await expect(page.getByRole('button', { name: 'recomeçar' })).toBeVisible();

    const srcs = await page
      .locator('.colagens__board img')
      .evaluateAll((els) => els.map((el) => el.getAttribute('src') || ''));
    expect(srcs.length).toBeGreaterThan(pieceIds.length);
    for (const src of srcs) {
      expect(src).toMatch(/^https:\/\/[^/]+\/colagens\//);
      expect(src).not.toMatch(
        /flor-suave|polaroid\.png|chaveiro\.png|coelho_|\/relogio|gabi-perolas/
      );
    }

    await page.locator('#nav-trigger').click();
    await expect(page.locator('.nav-drawer__link[data-nav-href="/colagens"]')).toBeVisible();
  });

  test('home menu includes Colagens after Archive', async ({ page }) => {
    await page.goto('/');

    const links = page.locator('.collage__nav a.collage__nav-link');
    await expect(links.nth(1)).toHaveAttribute('href', '/archive');
    await expect(links.nth(2)).toHaveAttribute('href', '/colagens');
  });

  test('dragging a piece moves it and stacking brings it to the front', async ({ page }) => {
    test.skip(pieceIds.length < 2, 'catalog needs at least two pieces');
    await page.goto('/colagens');

    const firstId = pieceIds[0];
    const secondId = pieceIds[1];
    const first = page.locator(`[data-colagens-piece="${firstId}"]`);
    const second = page.locator(`[data-colagens-piece="${secondId}"]`);
    const firstVisual = first.locator('[data-colagens-visual]');

    await expect(first.locator('[data-colagens-rotate]')).toBeVisible();
    await expect(first.locator('[data-colagens-scale]')).toBeVisible();

    const before = await first.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { x: r.left, y: r.top, z: el.style.zIndex };
    });

    await firstVisual.hover();
    await page.mouse.down();
    await page.mouse.move(before.x + 80, before.y + 60, { steps: 4 });
    await page.mouse.up();

    const after = await first.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { x: r.left, y: r.top, z: Number(el.style.zIndex || '0') };
    });

    expect(Math.abs(after.x - before.x) + Math.abs(after.y - before.y)).toBeGreaterThan(20);

    const parseZ = (el: HTMLElement) => {
      const z = getComputedStyle(el).zIndex;
      const n = Number.parseInt(z, 10);
      return Number.isFinite(n) ? n : 0;
    };

    const secondZ = await second.evaluate(parseZ);
    await second.locator('[data-colagens-visual]').evaluate((el) => {
      el.dispatchEvent(
        new PointerEvent('pointerdown', {
          bubbles: true,
          cancelable: true,
          button: 0,
          pointerId: 1,
          clientX: 1,
          clientY: 1,
        })
      );
      el.dispatchEvent(
        new PointerEvent('pointerup', {
          bubbles: true,
          cancelable: true,
          button: 0,
          pointerId: 1,
          clientX: 1,
          clientY: 1,
        })
      );
    });
    const secondZAfter = await second.evaluate(parseZ);
    expect(secondZAfter).toBeGreaterThan(secondZ);
  });

  test('persists layout across reload and recomeçar restores the initial collage', async ({
    page,
  }) => {
    test.skip(pieceIds.length < 1, 'catalog needs a piece');
    await page.goto('/colagens');
    await page.evaluate(() => localStorage.removeItem('gabi:colagens'));
    await page.reload();

    const pieceId = pieceIds[0];
    const piece = page.locator(`[data-colagens-piece="${pieceId}"]`);
    const visual = piece.locator('[data-colagens-visual]');
    const slider = piece.locator('[data-colagens-scale]');

    const initial = await piece.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { x: r.left, y: r.top, z: el.style.zIndex, scale: el.dataset.scale };
    });

    await visual.hover();
    await page.mouse.down();
    await page.mouse.move(initial.x + 90, initial.y + 70, { steps: 4 });
    await page.mouse.up();
    await slider.evaluate((el, value) => {
      const input = el as HTMLInputElement;
      input.value = value;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    }, '1.4');

    const moved = await piece.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { x: r.left, y: r.top, z: el.style.zIndex, scale: el.dataset.scale };
    });
    expect(Math.abs(moved.x - initial.x) + Math.abs(moved.y - initial.y)).toBeGreaterThan(20);
    expect(moved.scale).toBe('1.4');

    const stored = await page.evaluate(() => localStorage.getItem('gabi:colagens'));
    expect(stored).toBeTruthy();
    expect(stored).toContain(pieceId);
    expect(stored).toContain('"scale":1.4');

    await page.reload();

    const restored = await piece.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { x: r.left, y: r.top, z: el.style.zIndex, scale: el.dataset.scale };
    });
    expect(Math.abs(restored.x - moved.x)).toBeLessThan(8);
    expect(Math.abs(restored.y - moved.y)).toBeLessThan(8);
    expect(restored.z).toBe(moved.z);
    expect(restored.scale).toBe('1.4');

    await page.getByRole('button', { name: 'recomeçar' }).click({ force: true });

    const afterReset = await piece.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { x: r.left, y: r.top, z: el.style.zIndex, scale: el.dataset.scale };
    });
    expect(Math.abs(afterReset.x - initial.x)).toBeLessThan(8);
    expect(Math.abs(afterReset.y - initial.y)).toBeLessThan(8);
    expect(afterReset.z).toBe(initial.z);
    expect(afterReset.scale).toBe(initial.scale);
    expect(await page.evaluate(() => localStorage.getItem('gabi:colagens'))).toBeNull();
  });
});
