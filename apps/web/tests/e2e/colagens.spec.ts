import { expect, test } from '@playwright/test';

test.describe('Colagens playground', () => {
  test('renders the default page bg, white board, pieces, and nav links', async ({ page }) => {
    await page.goto('/colagens');

    await expect(page.locator('body')).toHaveAttribute('data-bg-color', 'light');
    await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(242, 242, 242)');
    await expect(page.locator('.colagens__board')).toHaveCSS(
      'background-color',
      'rgb(255, 255, 255)'
    );
    await expect(page.locator('.colagens__board')).toHaveCSS('border-radius', '36px');
    await expect(page.locator('h1.visually-hidden')).toHaveText('Colagens');
    await expect(page.locator('.colagens__board [data-colagens-piece]')).toHaveCount(8);
    await expect(page.locator('[data-collage-edit-toggle]')).toHaveCount(0);
    await expect(page.locator('[data-colagens-rotate]')).toHaveCount(8);
    await expect(page.locator('[data-colagens-scale]')).toHaveCount(8);
    await expect(page.getByRole('button', { name: 'recomeçar' })).toBeVisible();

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
    await page.goto('/colagens');

    const flor = page.locator('[data-colagens-piece="flor-suave"]');
    const polaroid = page.locator('[data-colagens-piece="polaroid"]');
    const florVisual = flor.locator('[data-colagens-visual]');

    await expect(flor.locator('[data-colagens-rotate]')).toBeVisible();
    await expect(flor.locator('[data-colagens-scale]')).toBeVisible();

    const before = await flor.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { x: r.left, y: r.top, z: el.style.zIndex };
    });

    await florVisual.hover();
    await page.mouse.down();
    await page.mouse.move(before.x + 80, before.y + 60, { steps: 4 });
    await page.mouse.up();

    const after = await flor.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { x: r.left, y: r.top, z: Number(el.style.zIndex || '0') };
    });

    expect(Math.abs(after.x - before.x) + Math.abs(after.y - before.y)).toBeGreaterThan(20);

    const parseZ = (el: HTMLElement) => {
      const z = getComputedStyle(el).zIndex;
      const n = Number.parseInt(z, 10);
      return Number.isFinite(n) ? n : 0;
    };

    const polaroidZ = await polaroid.evaluate(parseZ);
    await polaroid.locator('[data-colagens-visual]').evaluate((el) => {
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
    const polaroidZAfter = await polaroid.evaluate(parseZ);
    expect(polaroidZAfter).toBeGreaterThan(polaroidZ);
  });

  test('persists layout across reload and recomeçar restores the initial collage', async ({
    page,
  }) => {
    await page.goto('/colagens');
    await page.evaluate(() => localStorage.removeItem('gabi:colagens'));
    await page.reload();

    const flor = page.locator('[data-colagens-piece="flor-suave"]');
    const florVisual = flor.locator('[data-colagens-visual]');
    const slider = flor.locator('[data-colagens-scale]');

    const initial = await flor.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { x: r.left, y: r.top, z: el.style.zIndex, scale: el.dataset.scale };
    });

    await florVisual.hover();
    await page.mouse.down();
    await page.mouse.move(initial.x + 90, initial.y + 70, { steps: 4 });
    await page.mouse.up();
    await slider.evaluate((el, value) => {
      const input = el as HTMLInputElement;
      input.value = value;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    }, '1.4');

    const moved = await flor.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { x: r.left, y: r.top, z: el.style.zIndex, scale: el.dataset.scale };
    });
    expect(Math.abs(moved.x - initial.x) + Math.abs(moved.y - initial.y)).toBeGreaterThan(20);
    expect(moved.scale).toBe('1.4');

    const stored = await page.evaluate(() => localStorage.getItem('gabi:colagens'));
    expect(stored).toBeTruthy();
    expect(stored).toContain('flor-suave');
    expect(stored).toContain('"scale":1.4');

    await page.reload();

    const restored = await flor.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { x: r.left, y: r.top, z: el.style.zIndex, scale: el.dataset.scale };
    });
    expect(Math.abs(restored.x - moved.x)).toBeLessThan(8);
    expect(Math.abs(restored.y - moved.y)).toBeLessThan(8);
    expect(restored.z).toBe(moved.z);
    expect(restored.scale).toBe('1.4');

    await page.getByRole('button', { name: 'recomeçar' }).click({ force: true });

    const afterReset = await flor.evaluate((el) => {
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
