import { expect, type Page, test } from '@playwright/test';
import { mockCatalogApi } from './fixtures/catalog-mock';
import { UPLOAD_DONE_TIMEOUT } from './fixtures/upload';

/**
 * #417 — no modal da peça do Acervo, a descrição PT/EN (com contador e o limite) e as imagens
 * auxiliares (enviar, reordenar, remover) chegam ao documento salvo.
 */

/** 1×1 PNG. */
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64'
);

const LIMIT = 1000;

type SavedItem = {
  description?: unknown;
  images?: { key: string; width: number; height: number; ext?: string; formats?: string[] }[];
};

async function openBoard(page: Page) {
  await mockCatalogApi(page);
  const uploads: string[] = [];
  const puts: Record<string, unknown> = {};
  const pruned: string[] = [];
  const ok = { status: 200, contentType: 'application/json', body: '{"success":true}' };
  await page.route(/\/archive\/[^/?#]+\.(avif|webp|jpg|png)(\?.*)?$/, (route) =>
    route.fulfill({ status: 200, contentType: 'image/png', body: TINY_PNG })
  );
  await page.route('**/api/media/upload', async (route) => {
    const body = route.request().postDataBuffer()?.toString('latin1') ?? '';
    uploads.push(body.match(/name="key"\r\n\r\n([^\r\n]+)/)?.[1] ?? '');
    await route.fulfill(ok);
  });
  await page.route('**/api/media/prune', async (route) => {
    const keys = (route.request().postDataJSON() as { keys: string[] }).keys;
    pruned.push(...keys);
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ deleted: keys, kept: [], failed: [] }),
    });
  });
  await page.route('**/api/db/reindex', (route) => route.fulfill(ok));
  await page.route('**/api/catalogs/*', async (route) => {
    if (route.request().method() === 'PUT') {
      puts[new URL(route.request().url()).pathname] = route.request().postDataJSON();
      await route.fulfill(ok);
      return;
    }
    await route.fallback();
  });
  await page.goto('/admin');
  await expect(page.locator('[data-list] tr[data-item]').first()).toBeVisible();
  return { uploads, puts, pruned };
}

async function addExtra(page: Page, name: string) {
  await page
    .locator('[data-field="extra-file"]')
    .setInputFiles({ name, mimeType: 'image/png', buffer: TINY_PNG });
  await expect(page.locator('[data-toast]')).toContainText('Imagem auxiliar enviada', {
    timeout: UPLOAD_DONE_TIMEOUT,
  });
}

test('Acervo: descrição PT/EN e auxiliares (enviar, reordenar, remover) chegam ao save', async ({
  page,
}) => {
  const { uploads, puts, pruned } = await openBoard(page);
  const id = 'projetopessoal-camisetacavalo';
  await page.locator(`[data-list] [data-action="select"][data-id="${id}"]`).click();
  const dialog = page.locator('[data-piece-dialog]');
  await expect(dialog).toBeVisible();

  // Descrição: contador "N / limite" e o limite no próprio campo.
  const pt = dialog.locator('[data-field="description"]');
  const en = dialog.locator('[data-field="description-en"]');
  await expect(pt).toHaveAttribute('maxlength', String(LIMIT));
  // O contador é a descrição acessível do campo (`aria-describedby`, #474).
  await expect(pt).toHaveAccessibleDescription(`0 / ${LIMIT}`);
  await pt.fill('Camiseta estampada.\nSerigrafia.');
  await expect(pt).toHaveAccessibleDescription(`31 / ${LIMIT}`);
  await en.fill('Printed t-shirt.');
  // Acima do limite o campo não aceita: o navegador corta no `maxlength`.
  await en.fill('a'.repeat(LIMIT + 50));
  expect((await en.inputValue()).length).toBeLessThanOrEqual(LIMIT);
  await en.fill('Printed t-shirt.');

  // Auxiliares: duas enviadas, a segunda sobe, a outra sai.
  await addExtra(page, 'detalhe.png');
  await addExtra(page, 'parede.png');
  const items = dialog.locator('[data-extra-image]');
  await expect(items).toHaveCount(2);
  const keysBefore = uploads.filter((key) => key.endsWith('.png'));
  expect(keysBefore).toHaveLength(2);
  await dialog.locator('[data-action="extra-up"][data-index="1"]').click();
  await expect(dialog.locator('[data-action="extra-up"][data-index="0"]')).toBeDisabled();
  await dialog.locator('[data-action="extra-remove"][data-index="1"]').click();
  await expect(items).toHaveCount(1);

  await page.keyboard.press('Escape');
  await page.locator('[data-action="save"]').click();
  await expect(page.locator('[data-toast]')).toContainText('Salvo no R2');

  const manifest = puts['/api/catalogs/archive'] as { items: Record<string, SavedItem> };
  const saved = manifest.items[id];
  expect(saved.description).toEqual({
    pt: 'Camiseta estampada.\nSerigrafia.',
    en: 'Printed t-shirt.',
  });
  // Ficou a segunda enviada (que subiu); a primeira foi removida.
  expect(saved.images).toHaveLength(1);
  const [kept] = saved.images ?? [];
  expect(`${kept.key}.png`).toBe(keysBefore[1]);
  expect(kept.key).toMatch(new RegExp(`^archive/${id}-aux-[a-z0-9]+$`));
  expect(kept).toMatchObject({ width: 1, height: 1, ext: 'png', formats: ['webp'] });
  // A auxiliar removida sai do bucket depois do save; os objetos da que ficou, não. (O `.avif`
  // que nunca subiu entra na lista do janitor como derivado possível, como na principal.)
  const removedStem = keysBefore[0].replace(/\.png$/, '');
  expect(pruned).toEqual(expect.arrayContaining([`${removedStem}.png`, `${removedStem}.webp`]));
  expect(pruned).not.toContain(`${kept.key}.png`);
  expect(pruned).not.toContain(`${kept.key}.webp`);
});

test('Acervo: o modal mostra as auxiliares e a descrição que o catálogo já tem', async ({
  page,
}) => {
  await openBoard(page);
  await page.locator('[data-list] [data-action="select"][data-id="aleste-cartazinbloom"]').click();
  const dialog = page.locator('[data-piece-dialog]');
  await expect(dialog.locator('[data-extra-image]')).toHaveCount(2);
  await expect(dialog.locator('[data-field="description-en"]')).toHaveValue(
    'Poster for the In Bloom exhibition.\nRisograph print, two colours.'
  );
});
