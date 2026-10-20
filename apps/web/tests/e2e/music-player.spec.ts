import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, type Page, test } from '@playwright/test';

const SILENCE = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'fixtures/silence.mp3'));

const MANIFEST = {
  version: 1,
  catalog: 'music',
  mode: 'loop',
  order: ['lullaby', 'kawaii'],
  items: {
    lullaby: { id: 'lullaby', key: 'music/lullaby.mp3', title: 'Happy Lullaby', ext: 'mp3' },
    kawaii: { id: 'kawaii', key: 'music/kawaii.mp3', title: 'Kawaii 8bit', ext: 'mp3' },
  },
};

async function mockMusic(page: Page, manifest: unknown | null) {
  await page.route('**/catalogs/music.manifest.json', (route) =>
    manifest
      ? route.fulfill({
          status: 200,
          contentType: 'application/json',
          headers: { 'Access-Control-Allow-Origin': '*' },
          body: JSON.stringify(manifest),
        })
      : route.fulfill({ status: 404, body: 'missing' })
  );
  await page.route('**/music/*.mp3*', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'audio/mpeg',
      headers: { 'Access-Control-Allow-Origin': '*', 'Accept-Ranges': 'bytes' },
      body: SILENCE,
    })
  );
}

const player = (page: Page) => page.locator('[data-music-player]');
const toggle = (page: Page) => page.locator('[data-music-toggle]');

test.describe('Music player (#39)', () => {
  test('stays hidden when there is no playlist in R2', async ({ page }) => {
    await mockMusic(page, null);
    await page.goto('/about');
    await page.waitForLoadState('load');
    await page.waitForTimeout(800);
    await expect(player(page)).toBeHidden();
  });

  test('stays hidden for an empty playlist', async ({ page }) => {
    await mockMusic(page, { ...MANIFEST, order: [], items: {} });
    await page.goto('/about');
    await page.waitForTimeout(800);
    await expect(player(page)).toBeHidden();
  });

  test('shows the control, plays on click and keeps playing across routes', async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, 'drawer navigation is desktop-only here');
    await mockMusic(page, MANIFEST);
    await page.goto('/about');

    await expect(player(page)).toBeVisible();
    // Autoplay may be allowed (playing) or blocked until a gesture (waiting).
    await expect(player(page)).toHaveAttribute('data-state', /^(waiting|playing)$/);

    if ((await player(page).getAttribute('data-state')) === 'waiting') {
      await toggle(page).click();
    }
    await expect(player(page)).toHaveAttribute('data-state', 'playing');
    await expect(toggle(page)).toHaveAttribute('aria-pressed', 'true');

    // Mark the persisted node: a re-mounted player would lose the marker.
    await player(page).evaluate((el) => {
      (el as HTMLElement & { __musicMarker?: boolean }).__musicMarker = true;
    });

    await page.locator('#nav-trigger').click();
    await page.locator('.nav-drawer__link[href="/archive"]').click();
    await expect(page).toHaveURL(/\/archive/);

    await expect(player(page)).toHaveAttribute('data-state', 'playing');
    expect(
      await player(page).evaluate(
        (el) => (el as HTMLElement & { __musicMarker?: boolean }).__musicMarker === true
      )
    ).toBe(true);
    await expect(page.locator('[data-music-player]')).toHaveCount(1);
  });

  test('remembers a pause across visits', async ({ page }) => {
    await mockMusic(page, MANIFEST);
    await page.goto('/about');
    await expect(player(page)).toBeVisible();
    if ((await player(page).getAttribute('data-state')) !== 'playing') {
      await toggle(page).click();
      await expect(player(page)).toHaveAttribute('data-state', 'playing');
    }

    await toggle(page).click();
    await expect(player(page)).toHaveAttribute('data-state', 'paused');
    await expect(toggle(page)).toHaveAttribute('aria-label', 'Tocar música');

    await page.reload();
    await expect(player(page)).toHaveAttribute('data-state', 'paused');
    expect(await page.evaluate(() => localStorage.getItem('gabi-music'))).toBe('paused');
  });
});
