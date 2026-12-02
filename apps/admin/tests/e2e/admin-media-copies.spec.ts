import { expect, type Page, test } from '@playwright/test';
import { mockCatalogApi } from './fixtures/catalog-mock';
import { fulfillTinyImage, TINY_PNG } from './fixtures/read-route';
import { UPLOAD_DONE_TIMEOUT } from './fixtures/upload';

/**
 * Cópias menores das peças (#696): o save que não mexe na imagem mantém as cópias de toda peça; trocar
 * ou apagar a imagem tira as cópias dela do documento e, depois do save, do bucket. O admin ainda não
 * grava cópias novas (#697).
 */

/** No nome da imagem (`isCopyKeyOf`): `<key>-<largura>w-<versão>.webp`. */
const copies = (catalog: string, id: string) =>
  [320, 640].map((width) => ({ width, key: `${catalog}/${id}-${width}w-mk1.webp` }));
const keysOf = (catalog: string, id: string) => copies(catalog, id).map(({ key }) => key);

const archiveItem = (id: string) => ({
  id,
  key: `archive/${id}`,
  title: { pt: id },
  date: '2026',
  width: 1080,
  height: 1350,
  ext: 'png',
  formats: ['webp'],
  copies: copies('archive', id),
  images: [
    {
      key: `archive/${id}-aux`,
      width: 900,
      height: 600,
      ext: 'jpg',
      formats: [],
      copies: copies('archive', `${id}-aux`),
    },
  ],
});
const colagensItem = (id: string) => ({
  id,
  key: `colagens/${id}`,
  title: id,
  width: 1080,
  height: 1080,
  ext: 'png',
  formats: ['webp'],
  copies: copies('colagens', id),
});
const manifests = {
  archive: {
    version: 1,
    catalog: 'archive',
    order: ['flor', 'lua'],
    items: { flor: archiveItem('flor'), lua: archiveItem('lua') },
  },
  colagens: {
    version: 1,
    catalog: 'colagens',
    order: ['flor', 'lua'],
    items: { flor: colagensItem('flor'), lua: colagensItem('lua') },
  },
};

type Item = { copies?: unknown; images?: { copies?: unknown }[] };
type Saved = { order: string[]; items: Record<string, Item> };
type Writes = { puts: Saved[]; prunes: string[][] };

async function openBoard(page: Page, name: 'archive' | 'colagens'): Promise<Writes> {
  const writes: Writes = { puts: [], prunes: [] };
  const ok = { status: 200, contentType: 'application/json', body: '{"success":true}' };
  await mockCatalogApi(page, manifests);
  await page.route(/\/(archive|colagens)\/[^/?#]+\.(avif|webp|jpg|png)(\?.*)?$/, fulfillTinyImage);
  await page.route('**/api/db/reindex', (route) => route.fulfill(ok));
  await page.route('**/api/media/upload', (route) => route.fulfill({ ...ok, body: '{"key":"x"}' }));
  await page.route('**/api/media/prune', async (route) => {
    const { keys } = route.request().postDataJSON() as { keys: string[] };
    writes.prunes.push(keys);
    await route.fulfill({
      ...ok,
      body: JSON.stringify({ deleted: keys, kept: [], failed: [] }),
    });
  });
  await page.route('**/api/catalogs/*', async (route) => {
    if (route.request().method() !== 'PUT') {
      await route.fallback();
      return;
    }
    writes.puts.push(route.request().postDataJSON() as Saved);
    await route.fulfill(ok);
  });
  await page.goto(name === 'archive' ? '/admin' : '/admin/colagens');
  await expect(page.locator('[data-list] tr[data-item]')).toHaveCount(2);
  return writes;
}

const openPiece = (page: Page, id: string) =>
  page.locator(`[data-list] tr[data-item="${id}"] [data-action="select"]`).click();

async function save(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Concluir' }).click();
  await page.locator('[data-action="save"]').click();
  await expect(page.locator('[data-toast]')).toContainText('Salvo no R2.');
}

for (const name of ['archive', 'colagens'] as const) {
  test.describe(`Admin ${name}: cópias menores (#696)`, () => {
    test('título e ordem novos mantêm as cópias de toda peça e não apagam nada', async ({
      page,
    }) => {
      const writes = await openBoard(page, name);
      await openPiece(page, 'flor');
      await page.locator('[data-field="title"]').fill('Título novo');
      await page.locator('[data-piece-dialog] [data-action="move-down"]').click();
      await save(page);

      const saved = writes.puts[0] as Saved;
      expect(saved.order).toEqual(['lua', 'flor']);
      for (const id of ['flor', 'lua']) {
        expect(saved.items[id]?.copies).toEqual(copies(name, id));
        if (name === 'archive') {
          expect(saved.items[id]?.images?.[0]?.copies).toEqual(copies(name, `${id}-aux`));
        }
      }
      expect(writes.prunes).toEqual([]);
    });

    test('trocar o arquivo larga as cópias da peça e as apaga depois do save', async ({ page }) => {
      const writes = await openBoard(page, name);
      await openPiece(page, 'flor');
      await page
        .locator('[data-field="file"]')
        .setInputFiles({ name: 'troca.png', mimeType: 'image/png', buffer: TINY_PNG });
      await expect(page.locator('[data-toast]')).toContainText('Arquivo enviado', {
        timeout: UPLOAD_DONE_TIMEOUT,
      });
      await save(page);

      const saved = writes.puts[0] as Saved;
      expect(saved.items.flor).not.toHaveProperty('copies');
      expect(saved.items.lua?.copies).toEqual(copies(name, 'lua'));
      expect(writes.prunes).toHaveLength(1);
      expect(writes.prunes[0]).toEqual(expect.arrayContaining(keysOf(name, 'flor')));
      expect(writes.prunes[0]?.filter((key) => key.includes('lua'))).toEqual([]);
      if (name === 'archive') {
        // A auxiliar não foi trocada: fica, com as cópias dela.
        expect(saved.items.flor?.images?.[0]?.copies).toEqual(copies(name, 'flor-aux'));
        expect(writes.prunes[0]?.filter((key) => key.includes('flor-aux'))).toEqual([]);
      }
    });

    test('apagar a peça apaga as cópias dela, e só as dela', async ({ page }) => {
      const writes = await openBoard(page, name);
      await openPiece(page, 'flor');
      page.once('dialog', (dialog) => void dialog.accept());
      await page.locator('[data-piece-dialog] [data-action="delete"]').click();
      await page.locator('[data-action="save"]').click();
      await expect(page.locator('[data-toast]')).toContainText('Salvo no R2.');

      const gone = [
        ...keysOf(name, 'flor'),
        ...(name === 'archive' ? keysOf(name, 'flor-aux') : []),
      ];
      expect(writes.prunes[0]).toEqual(expect.arrayContaining(gone));
      expect(writes.prunes[0]?.filter((key) => key.includes('lua'))).toEqual([]);
    });
  });
}

test('remover a auxiliar do Acervo apaga as cópias dela, e as da principal ficam (#696)', async ({
  page,
}) => {
  const writes = await openBoard(page, 'archive');
  await openPiece(page, 'flor');
  await page.locator('[data-action="extra-remove"]').click();
  await save(page);

  expect((writes.puts[0] as Saved).items.flor?.copies).toEqual(copies('archive', 'flor'));
  expect(writes.prunes[0]).toEqual(expect.arrayContaining(keysOf('archive', 'flor-aux')));
  for (const key of keysOf('archive', 'flor')) {
    expect(writes.prunes[0]).not.toContain(key);
  }
});
