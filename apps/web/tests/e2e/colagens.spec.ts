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
    await expect(page.locator('.colagens__board .collage-editable')).toHaveCount(8);
    await expect(page.locator('.collage-editable--interactive')).toHaveCount(8);
    await expect(page.locator('[data-collage-controls]')).toHaveCount(0);
    await expect(page.locator('[data-collage-edit-toggle]')).toHaveCount(8);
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

    const flor = page.locator('[data-collage-editor-item="flor-suave"]');
    const polaroid = page.locator('[data-collage-editor-item="polaroid"]');
    const florInspector = page.locator('[data-collage-inspector="flor-suave"]');
    const polaroidInspector = page.locator('[data-collage-inspector="polaroid"]');

    // Ativa edição na peça para exibir o HUD e o handle de arraste
    await florInspector.locator('[data-collage-edit-toggle]').click();
    const florHandle = florInspector.locator('[data-collage-drag-handle]');
    await expect(florHandle).toBeVisible();

    const before = await flor.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { x: r.left, y: r.top, z: el.style.zIndex };
    });

    await florHandle.hover();
    await page.mouse.down();
    await page.mouse.move(before.x + 80, before.y + 60, { steps: 4 });
    await page.mouse.up();

    const after = await flor.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { x: r.left, y: r.top, z: Number(el.style.zIndex || '0') };
    });

    expect(Math.abs(after.x - before.x) + Math.abs(after.y - before.y)).toBeGreaterThan(20);

    // Fecha a HUD da flor para o chip Editar da polaroid não ficar atrás do card.
    await florInspector.locator('[data-collage-edit-toggle]').click();
    await expect(flor).not.toHaveAttribute('data-collage-editing', 'true');

    // Ativa edição na polaroid para manipular z-index
    await polaroidInspector.locator('[data-collage-edit-toggle]').click();
    const polaroidHandle = polaroidInspector.locator('[data-collage-drag-handle]');
    await expect(polaroidHandle).toBeVisible();

    const parseZ = (el: HTMLElement) => {
      const z = getComputedStyle(el).zIndex;
      const n = Number.parseInt(z, 10);
      return Number.isFinite(n) ? n : 0;
    };

    const polaroidZ = await polaroid.locator('.collage-editable__visual').evaluate(parseZ);
    await polaroidInspector.locator('[data-collage-z-inc]').click();
    const polaroidZAfter = await polaroid.locator('.collage-editable__visual').evaluate(parseZ);

    expect(polaroidZAfter).toBeGreaterThan(polaroidZ);
  });

  test('persists layout across reload and recomeçar restores the initial collage', async ({
    page,
  }) => {
    await page.goto('/colagens');
    await page.evaluate(() => localStorage.removeItem('gabi:colagens'));
    await page.reload();

    const flor = page.locator('[data-collage-editor-item="flor-suave"]');
    const florInspector = page.locator('[data-collage-inspector="flor-suave"]');
    await florInspector.locator('[data-collage-edit-toggle]').click();
    const florHandle = florInspector.locator('[data-collage-drag-handle]');
    await expect(florHandle).toBeVisible();

    const initial = await flor.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { x: r.left, y: r.top, z: el.style.zIndex };
    });

    await florHandle.hover();
    await page.mouse.down();
    await page.mouse.move(initial.x + 90, initial.y + 70, { steps: 4 });
    await page.mouse.up();

    const moved = await flor.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { x: r.left, y: r.top, z: el.style.zIndex };
    });
    expect(Math.abs(moved.x - initial.x) + Math.abs(moved.y - initial.y)).toBeGreaterThan(20);

    const stored = await page.evaluate(() => localStorage.getItem('gabi:colagens'));
    expect(stored).toBeTruthy();
    expect(stored).toContain('flor-suave');

    await page.reload();

    const restored = await flor.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { x: r.left, y: r.top, z: el.style.zIndex };
    });
    expect(Math.abs(restored.x - moved.x)).toBeLessThan(8);
    expect(Math.abs(restored.y - moved.y)).toBeLessThan(8);
    expect(restored.z).toBe(moved.z);

    await page.getByRole('button', { name: 'recomeçar' }).click({ force: true });

    const afterReset = await flor.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { x: r.left, y: r.top, z: el.style.zIndex };
    });
    expect(Math.abs(afterReset.x - initial.x)).toBeLessThan(8);
    expect(Math.abs(afterReset.y - initial.y)).toBeLessThan(8);
    expect(afterReset.z).toBe(initial.z);
    expect(await page.evaluate(() => localStorage.getItem('gabi:colagens'))).toBeNull();
  });
});
