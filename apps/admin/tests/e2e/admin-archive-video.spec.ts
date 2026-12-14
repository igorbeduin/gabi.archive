import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import { mockCatalogApi } from './fixtures/catalog-mock';
import { fulfillTinyImage, getOnly } from './fixtures/read-route';
import { UPLOAD_DONE_TIMEOUT } from './fixtures/upload';

/**
 * #814 — o Acervo aceita vídeo como principal ("Trocar arquivo") e como auxiliar ("Adicionar imagem
 * auxiliar"): sobe um objeto só, na key com a extensão, mostra o vídeo no modal e grava a largura e
 * a altura lidas dos metadados, sem `ext`, `formats` nem cópias. O arquivo do teste é um MP4 de
 * verdade, 48 × 60 (VP9, que o Chromium do Playwright decodifica).
 */

const MP4 = readFileSync(join(import.meta.dirname, 'fixtures', 'archive-video-48x60.mp4'));
const ID = 'projetopessoal-camisetacavalo';

type SavedItem = {
  key: string;
  width: number;
  height: number;
  ext?: string;
  formats?: string[];
  copies?: unknown;
  images?: { key: string; width: number; height: number; ext?: string; formats?: string[] }[];
};

async function openBoard(page: Page) {
  await mockCatalogApi(page);
  const uploads: { key: string; type: string }[] = [];
  const puts: Record<string, unknown> = {};
  const pruned: string[] = [];
  const ok = { status: 200, contentType: 'application/json', body: '{"success":true}' };
  await page.route(/\/archive\/[^/?#]+\.(avif|webp|jpg|png)(\?.*)?$/, fulfillTinyImage);
  // A miniatura do vídeo enviado, servida do "bucket".
  await page.route(
    /\/archive\/[^/?#]+\.mp4(\?.*)?$/,
    getOnly((route) => route.fulfill({ status: 200, contentType: 'video/mp4', body: MP4 }))
  );
  await page.route('**/api/media/upload', async (route) => {
    const body = route.request().postDataBuffer()?.toString('latin1') ?? '';
    uploads.push({
      key: body.match(/name="key"\r\n\r\n([^\r\n]+)/)?.[1] ?? '',
      type: body.match(/name="file"[^\r\n]*\r\nContent-Type: ([^\r\n]+)/)?.[1] ?? '',
    });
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

const video = (name: string) => ({ name, mimeType: 'video/mp4', buffer: MP4 });

test('Acervo: MP4 como auxiliar e como principal sobe a key com .mp4 e chega ao save', async ({
  page,
}) => {
  const { uploads, puts, pruned } = await openBoard(page);
  await page.locator(`[data-list] [data-action="select"][data-id="${ID}"]`).click();
  const dialog = page.locator('[data-piece-dialog]');
  await expect(dialog).toBeVisible();

  // Os dois campos aceitam vídeo.
  for (const field of ['file', 'extra-file']) {
    await expect(dialog.locator(`[data-field="${field}"]`)).toHaveAttribute(
      'accept',
      /video\/mp4.*video\/webm/
    );
  }

  // Auxiliar em vídeo: um upload só (sem WebP), na key com a extensão.
  await dialog.locator('[data-field="extra-file"]').setInputFiles(video('FAVORITOS abril.mp4'));
  await expect(page.locator('[data-toast]')).toContainText('Vídeo auxiliar enviado', {
    timeout: UPLOAD_DONE_TIMEOUT,
  });
  expect(uploads).toHaveLength(1);
  const extraKey = uploads[0].key;
  expect(extraKey).toMatch(new RegExp(`^archive/${ID}-aux-[a-z0-9]+\\.mp4$`));
  expect(uploads[0].type).toBe('video/mp4');
  const thumb = dialog.locator('[data-extra-image] video');
  await expect(thumb).toHaveAttribute('src', new RegExp(`/${extraKey}$`));
  await expect(thumb).toHaveAttribute('aria-label', /\S/);

  // Principal em vídeo ("Trocar arquivo"): o modal mostra o vídeo e o nome do arquivo.
  await dialog.locator('[data-field="file"]').setInputFiles(video('loop.mp4'));
  await expect(page.locator('[data-toast]')).toContainText('Arquivo enviado', {
    timeout: UPLOAD_DONE_TIMEOUT,
  });
  expect(uploads).toHaveLength(2);
  const mainKey = uploads[1].key;
  expect(mainKey).toMatch(new RegExp(`^archive/${ID}-[a-z0-9]+\\.mp4$`));
  const preview = dialog.locator('[data-preview] video');
  await expect(preview).toHaveAttribute('src', new RegExp(`/${mainKey}$`));
  await expect(dialog.locator('[data-file-name]')).toHaveText(mainKey.split('/').pop() ?? '');
  // Parado no 1º quadro: sem controles nem autoplay, e o quadro carregado.
  await expect
    .poll(() => preview.evaluate((el: HTMLVideoElement) => el.readyState))
    .toBeGreaterThanOrEqual(1);
  expect(await preview.evaluate((el: HTMLVideoElement) => [el.paused, el.controls])).toEqual([
    true,
    false,
  ]);
  // A linha da tabela também mostra o vídeo.
  await expect(page.locator(`[data-list] tr[data-item="${ID}"] video`)).toHaveAttribute(
    'src',
    new RegExp(`/${mainKey}$`)
  );

  await page.keyboard.press('Escape');
  await page.locator('[data-action="save"]').click();
  await expect(page.locator('[data-toast]')).toContainText('Salvo no R2');

  const manifest = puts['/api/catalogs/archive'] as { items: Record<string, SavedItem> };
  const saved = manifest.items[ID];
  // Largura e altura dos metadados do vídeo; nada dos campos de imagem parada.
  expect(saved).toMatchObject({ key: mainKey, width: 48, height: 60 });
  expect(saved).not.toHaveProperty('ext');
  expect(saved).not.toHaveProperty('formats');
  expect(saved).not.toHaveProperty('copies');
  expect(saved.images).toEqual([{ key: extraKey, width: 48, height: 60 }]);
  // A imagem antiga sai do bucket; os vídeos citados, não.
  expect(pruned).toEqual(expect.arrayContaining([`archive/${ID}.png`]));
  expect(pruned).not.toContain(mainKey);
  expect(pruned).not.toContain(extraKey);
});
