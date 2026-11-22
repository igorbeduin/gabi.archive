import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { mockCatalogApi } from './fixtures/catalog-mock';

/**
 * #384 — o alt de toda imagem é o título: o admin não tem nenhum campo de alt, e o campo das
 * Colagens se chama "Título" (gravado em `title`).
 */
const DB_DIR = join(dirname(fileURLToPath(import.meta.url)), '../../../../packages/catalog/db');
const ok = { status: 200, contentType: 'application/json', body: '{"success":true}' };

function fixture(path: string) {
  return JSON.parse(readFileSync(join(DB_DIR, path), 'utf8'));
}

const ALT_FIELDS = '[data-field="alt"], [data-field="alt-en"], [data-field^="media-alt"]';

/** 1×1 PNG para a miniatura da mídia do case. */
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64'
);

test('Acervo: o modal não tem campo de alt', async ({ page }) => {
  const archive = fixture('archive.manifest.json');
  const id = archive.order[0];
  await mockCatalogApi(page, { archive });

  await page.goto('/admin');
  await page.locator(`[data-item="${id}"] [data-action="select"]`).click();
  const form = page.locator('[data-dialog-form]');
  await expect(form.locator('[data-field="title"]')).toBeVisible();
  await expect(form.locator(ALT_FIELDS)).toHaveCount(0);
  await expect(form).not.toContainText(/\bAlt\b/);
});

test('Branding: as mídias do case não têm campo de alt', async ({ page }) => {
  const langart = fixture('showcase/langart.json');
  await mockCatalogApi(page);
  // A miniatura carrega do próprio teste (#504): `showcase/langart.png` não existe no R2, e quando
  // o 404 chegava antes da última conferência (máquina carregada) o `<img>` já tinha virado o aviso
  // "Falha ao carregar", sem `alt` para conferir.
  await page.route(/\/showcase\/langart\.png$/, (route) =>
    route.fulfill({ status: 200, contentType: 'image/png', body: TINY_PNG })
  );
  await page.route('**/catalogs/showcase/langart.json*', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(langart) })
  );

  await page.goto('/admin/branding');
  await page
    .locator('[data-list] tr[data-item]', { hasText: 'Langart' })
    .locator('[data-action="select"]')
    .first()
    .click();
  const form = page.locator('[data-dialog-form]');
  await expect(form.locator('[data-media-list] li').first()).toBeVisible();
  await expect(form.locator(ALT_FIELDS)).toHaveCount(0);
  await expect(form).not.toContainText(/\bAlt\b/);
  // A miniatura da mídia usa o título do projeto, não o alt antigo gravado.
  await expect(form.locator('[data-media-list] img').first()).toHaveAttribute('alt', 'Langart');
});

test('Colagens: o campo se chama "Título" e grava em `title`', async ({ page }) => {
  // Manifesto antigo: o título da peça ainda está em `alt`.
  const colagens = {
    version: 1,
    catalog: 'colagens',
    order: ['flor'],
    items: {
      flor: { id: 'flor', key: 'colagens/flor', alt: 'Flor suave', width: 10, height: 10 },
    },
  };
  await mockCatalogApi(page, { colagens });
  const saved: { items?: Record<string, Record<string, unknown>> } = {};
  await page.route('**/api/db/reindex', (route) => route.fulfill(ok));
  await page.route('**/api/catalogs/*', async (route) => {
    if (route.request().method() === 'PUT') {
      Object.assign(saved, route.request().postDataJSON());
      await route.fulfill(ok);
      return;
    }
    await route.fallback();
  });

  await page.goto('/admin/colagens');
  await expect(page.locator('[data-item-title]')).toHaveText('Flor suave');
  await page.locator('[data-item="flor"] [data-action="select"]').click();
  const form = page.locator('[data-dialog-form]');
  await expect(form.locator(ALT_FIELDS)).toHaveCount(0);
  const title = form.getByLabel('Título');
  await expect(title).toHaveValue('Flor suave');

  await title.fill('Flor nova');
  // As Colagens editam num modal (#411): fecha antes de salvar.
  await page.getByRole('button', { name: 'Concluir' }).click();
  await page.locator('[data-action="save"]').click();
  await expect(page.locator('[data-toast]')).toContainText('Salvo no R2');
  expect(saved.items?.flor.title).toBe('Flor nova');
  expect(saved.items?.flor).not.toHaveProperty('alt');
});
