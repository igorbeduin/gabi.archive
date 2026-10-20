import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, type Page, test } from '@playwright/test';

const SILENCE = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), '../../../web/tests/e2e/fixtures/silence.mp3')
);

const musicFixture = {
  version: 1,
  catalog: 'music',
  mode: 'loop',
  order: ['lullaby', 'kawaii'],
  items: {
    lullaby: {
      id: 'lullaby',
      key: 'music/lullaby-abc.mp3',
      title: 'Happy Lullaby',
      artist: 'cynicmusic',
      duration: 39.6,
      ext: 'mp3',
    },
    kawaii: { id: 'kawaii', key: 'music/kawaii-abc.mp3', title: 'Kawaii 8bit', ext: 'mp3' },
  },
};

type Calls = { puts: unknown[]; deletes: string[]; uploads: string[]; reindex: number };

async function mockMusicApi(page: Page, manifest: unknown | null): Promise<Calls> {
  const calls: Calls = { puts: [], deletes: [], uploads: [], reindex: 0 };
  const ok = { status: 200, contentType: 'application/json', body: '{"success":true}' };
  await page.route('**/api/catalogs/music', async (route) => {
    const request = route.request();
    if (request.method() === 'PUT') {
      calls.puts.push(request.postDataJSON());
      await route.fulfill(ok);
      return;
    }
    await route.fulfill(
      manifest
        ? { status: 200, contentType: 'application/json', body: JSON.stringify(manifest) }
        : {
            status: 404,
            contentType: 'application/json',
            body: '{"error":"Catálogo não encontrado."}',
          }
    );
  });
  await page.route('**/api/media/upload', async (route) => {
    const key = /name="key"\r\n\r\n([^\r]+)/.exec(route.request().postData() || '')?.[1] || '';
    calls.uploads.push(key);
    await route.fulfill({ ...ok, body: JSON.stringify({ success: true, key }) });
  });
  await page.route('**/api/media?key=*', async (route) => {
    calls.deletes.push(new URL(route.request().url()).searchParams.get('key') || '');
    await route.fulfill(ok);
  });
  await page.route('**/api/db/reindex', async (route) => {
    calls.reindex += 1;
    await route.fulfill(ok);
  });
  await page.route('**/music/*.mp3', (route) =>
    route.fulfill({ status: 200, contentType: 'audio/mpeg', body: SILENCE })
  );
  return calls;
}

test.describe('Admin Música (/admin/music)', () => {
  test('starts empty when no playlist was saved yet', async ({ page }) => {
    await mockMusicApi(page, null);
    await page.goto('/admin/music');

    await expect(page.locator('[data-admin-nav] [data-nav="music"]')).toHaveClass(/is-active/);
    await expect(page.locator('h1')).toHaveText('Música');
    await expect(page.locator('[data-music-empty]')).toBeVisible();
    await expect(page.locator('[data-total-count]')).toHaveText('0');
    await expect(page.locator('[data-action="save"]')).toBeDisabled();
  });

  test('uploads tracks, reads the duration and saves the playlist', async ({ page }) => {
    const calls = await mockMusicApi(page, null);
    await page.goto('/admin/music');

    await page.locator('[data-upload-input]').setInputFiles({
      name: 'happy-lullaby.mp3',
      mimeType: 'audio/mpeg',
      buffer: SILENCE,
    });
    await expect(page.locator('.board__card--track')).toHaveCount(1);
    await expect(page.locator('[data-item-title]')).toHaveText('Happy lullaby');
    await expect(page.locator('.board__card-meta')).toContainText('0:01');
    expect(calls.uploads[0]).toMatch(/^music\/happy-lullaby-[a-z0-9]+\.mp3$/);

    await page.locator('[data-field="mode"]').selectOption('shuffle');
    await page.locator('[data-action="save"]').click();
    await expect(page.locator('[data-toast]')).toContainText('Salvo no R2');

    expect(calls.reindex).toBe(1);
    const saved = calls.puts[0] as {
      mode: string;
      order: string[];
      items: Record<string, { key: string }>;
    };
    expect(saved.mode).toBe('shuffle');
    expect(saved.order).toEqual(['happy-lullaby']);
    expect(saved.items['happy-lullaby']?.key).toBe(calls.uploads[0]);
    await expect(page.locator('[data-action="save"]')).toBeDisabled();
  });

  test('reorders, and deletes a removed track from the bucket only after saving', async ({
    page,
  }) => {
    const calls = await mockMusicApi(page, musicFixture);
    await page.goto('/admin/music');
    await expect(page.locator('.board__card--track')).toHaveCount(2);

    await page.locator('[data-action="move-down"][data-id="lullaby"]').click();
    await expect(page.locator('[data-item-title]').first()).toHaveText('Kawaii 8bit');

    await page.locator('[data-action="select"][data-id="lullaby"]').click();
    page.once('dialog', (dialog) => dialog.accept());
    await page.locator('[data-action="delete"]').click();
    await expect(page.locator('.board__card--track')).toHaveCount(1);
    expect(calls.deletes).toEqual([]);

    await page.locator('[data-action="save"]').click();
    await expect(page.locator('[data-toast]')).toContainText('Salvo no R2');
    expect((calls.puts[0] as { order: string[] }).order).toEqual(['kawaii']);
    expect(calls.deletes).toEqual(['music/lullaby-abc.mp3']);
  });

  test('edits title, artist and credit', async ({ page }) => {
    const calls = await mockMusicApi(page, musicFixture);
    await page.goto('/admin/music');
    await page.locator('[data-action="select"][data-id="kawaii"]').click();

    await page.locator('[data-field="title"]').fill('Kawaii');
    await page.locator('[data-field="artist"]').fill('haruta');
    await page.locator('[data-field="credit"]').fill('CC0 — opengameart.org');
    await expect(page.locator('[data-item="kawaii"] [data-item-title]')).toHaveText('Kawaii');

    await page.locator('[data-action="save"]').click();
    await expect(page.locator('[data-toast]')).toContainText('Salvo no R2');
    const saved = calls.puts[0] as { items: Record<string, Record<string, string>> };
    expect(saved.items.kawaii).toMatchObject({
      title: 'Kawaii',
      artist: 'haruta',
      credit: 'CC0 — opengameart.org',
    });
  });
});
