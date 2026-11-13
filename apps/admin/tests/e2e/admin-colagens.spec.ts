import { expect, test } from '@playwright/test';
import { mockCatalogApi } from './fixtures/catalog-mock';

const colagensFixture = {
  version: 1,
  catalog: 'colagens',
  order: ['flor'],
  items: {
    flor: {
      id: 'flor',
      key: 'colagens/flor',
      alt: 'Flor suave',
      width: 1208,
      height: 1400,
      ext: 'jpg',
      // Campos antigos (#305): o manifesto do R2 ainda os tem, e o admin não os mostra nem grava.
      z: 1,
      rotation: -12,
      scale: 1.25,
    },
  },
};

test.describe('Admin Colagens (/admin/colagens)', () => {
  test.beforeEach(async ({ page }) => {
    await mockCatalogApi(page, { colagens: colagensFixture });
  });

  test('should activate nav, render the list and keep save disabled until dirty', async ({
    page,
  }) => {
    await page.goto('/admin/colagens');

    const nav = page.locator('[data-admin-nav]');
    await expect(nav.locator('[data-nav="colagens"]')).toHaveClass(/is-active/);
    await expect(nav.locator('[data-nav="archive"]')).toBeVisible();

    await expect(page.locator('h1')).toHaveText('Colagens');
    await expect(page.locator('[data-list]')).toBeVisible();
    await expect(page.locator('.board__card')).toHaveCount(1);
    await expect(page.locator('[data-item-title]')).toHaveText('Flor suave');
    await expect(page.locator('[data-total-count]')).toHaveText('1');

    const save = page.locator('[data-action="save"]');
    await expect(save).toBeDisabled();

    await page.locator('[data-action="new"]').click();
    await expect(page.locator('[data-inspector-form]')).toBeVisible();
    await expect(page.locator('[data-field="title"]')).toHaveValue('Nova peça');
    await expect(page.locator('.board__card')).toHaveCount(2);
    await expect(page.locator('[data-total-count]')).toHaveText('2');
    await expect(save).toBeEnabled();
  });

  test('should not show z, rotation or scale and drop them on save (#305)', async ({ page }) => {
    const puts: unknown[] = [];
    const ok = { status: 200, contentType: 'application/json', body: '{"success":true}' };
    await page.route('**/api/db/reindex', (route) => route.fulfill(ok));
    await page.route('**/api/catalogs/colagens', async (route) => {
      if (route.request().method() !== 'PUT') {
        await route.fallback();
        return;
      }
      puts.push(route.request().postDataJSON());
      await route.fulfill(ok);
    });

    await page.goto('/admin/colagens');
    await page.locator('[data-action="select"][data-id="flor"]').first().click();

    const form = page.locator('[data-inspector-form]');
    await expect(form.locator('[data-field="title"]')).toHaveValue('Flor suave');
    await expect(form.locator('[data-field="z"]')).toHaveCount(0);
    await expect(form.locator('[data-field="rotation"]')).toHaveCount(0);
    await expect(form.locator('[data-field="scale"]')).toHaveCount(0);
    await expect(form).not.toContainText('Rotação');
    await expect(form).not.toContainText('Escala');

    await form.locator('[data-field="title"]').fill('Flor nova');
    await page.locator('[data-action="save"]').click();
    await expect.poll(() => puts.length).toBe(1);

    const saved = puts[0] as { items: Record<string, Record<string, unknown>> };
    expect(saved.items.flor).toMatchObject({ id: 'flor', title: 'Flor nova' });
    expect(saved.items.flor).not.toHaveProperty('z');
    expect(saved.items.flor).not.toHaveProperty('rotation');
    expect(saved.items.flor).not.toHaveProperty('scale');
  });
});
