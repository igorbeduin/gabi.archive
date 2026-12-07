import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expectMusicState, MUSIC_SHOWN } from './fixtures/corner';
import { hoverUntilMediaLoaded } from './fixtures/directory';
import { expect, type Page, test } from './fixtures/test';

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

/**
 * Navega e espera o player decidir: ele só busca a playlist com a página ociosa, e a decisão
 * (esconder ou mostrar) sai logo depois da resposta. O `evaluate` final roda numa tarefa depois
 * do corpo da resposta, quando o `start()` do player já tratou a playlist.
 */
async function gotoAndAwaitManifest(page: Page, path: string) {
  const manifest = page.waitForResponse('**/catalogs/music.manifest.json');
  await page.goto(path);
  await (await manifest).finished();
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));
}

const player = (page: Page) => page.locator('[data-music-player]');
const toggle = (page: Page) => page.locator('[data-music-toggle]');

test.describe('Music player (#39)', () => {
  test('stays hidden when there is no playlist in R2', async ({ page }) => {
    await mockMusic(page, null);
    await gotoAndAwaitManifest(page, '/about');
    await expect(player(page)).toBeHidden();
  });

  test('stays hidden for an empty playlist', async ({ page }) => {
    await mockMusic(page, { ...MANIFEST, order: [], items: {} });
    await gotoAndAwaitManifest(page, '/about');
    await expect(player(page)).toBeHidden();
  });

  test('shows the control, plays on click and keeps playing across routes', async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, 'drawer navigation is desktop-only here');
    await mockMusic(page, MANIFEST);
    await page.goto('/about');

    await expectMusicState(page, MUSIC_SHOWN);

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
    await expectMusicState(page, MUSIC_SHOWN);
    await expect(player(page)).toBeVisible();
    if ((await player(page).getAttribute('data-state')) !== 'playing') {
      await toggle(page).click();
      await expect(player(page)).toHaveAttribute('data-state', 'playing');
    }

    await toggle(page).click();
    await expect(player(page)).toHaveAttribute('data-state', 'paused');
    // O nome começa pelo texto visível, "MÚSICA OFF" (#548).
    await expect(toggle(page)).toHaveAttribute('aria-label', 'Música off, tocar música');

    await page.reload();
    await expectMusicState(page, 'paused');
    expect(await page.evaluate(() => localStorage.getItem('gabi-music'))).toBe('paused');
  });

  test('follows voltar to light text on a dark hover (#81)', { tag: '@r2-media' }, async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, 'directory hover is desktop-only');
    await mockMusic(page, MANIFEST);
    await page.goto('/branding');
    await expectMusicState(page, MUSIC_SHOWN);
    await expect(player(page)).toBeVisible();
    await expect(player(page)).toHaveCSS('color', 'rgb(26, 26, 26)');

    // Langart: black behind the top-right corner. Mídia do R2 real: espera o download (#650).
    await hoverUntilMediaLoaded(page, page.locator('.video-hover-trigger').first());
    await expect(player(page)).toHaveAttribute('data-hover-bg', 'dark', { timeout: 4000 });
    await expect(page.locator('#return-button')).toHaveAttribute('data-hover-bg', 'dark');
    await expect(player(page)).toHaveCSS('color', 'rgb(245, 245, 240)');

    await page.mouse.move(2, 2);
    await expect(player(page)).not.toHaveAttribute('data-hover-bg', { timeout: 2000 });
    await expect(player(page)).toHaveCSS('color', 'rgb(26, 26, 26)');
  });

  test('stays dark on a light hover (leticia)', async ({ page, isMobile }) => {
    test.skip(isMobile, 'directory hover is desktop-only');
    await mockMusic(page, MANIFEST);
    await page.goto('/branding');
    await expectMusicState(page, MUSIC_SHOWN);
    await expect(player(page)).toBeVisible();

    await page.locator('.video-hover-trigger').nth(1).hover();
    await expect(player(page)).toHaveAttribute('data-hover-bg', 'light', { timeout: 4000 });
    await expect(player(page)).toHaveCSS('color', 'rgb(26, 26, 26)');
  });

  test('keeps following voltar after a client-side navigation', { tag: '@r2-media' }, async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, 'drawer navigation and hover are desktop-only here');
    await mockMusic(page, MANIFEST);
    await page.goto('/trabalhos');
    await expectMusicState(page, MUSIC_SHOWN);
    await expect(player(page)).toBeVisible();

    await page.locator('#nav-trigger').click();
    await page.locator('.nav-drawer__link[href="/branding"]').click();
    await expect(page).toHaveURL(/\/branding/);

    await hoverUntilMediaLoaded(page, page.locator('.video-hover-trigger').first());
    await expect(player(page)).toHaveAttribute('data-hover-bg', 'dark', { timeout: 4000 });
    await expect(page.locator('#return-button')).toHaveAttribute('data-hover-bg', 'dark');
    await expect(player(page)).toHaveCSS('color', 'rgb(245, 245, 240)');

    await page.mouse.move(2, 2);
    await expect(player(page)).not.toHaveAttribute('data-hover-bg', { timeout: 2000 });
    await expect(page.locator('#return-button')).not.toHaveAttribute('data-hover-bg');
  });

  // Regression guard: /contato is light by inheritance (body.bg-black, #627), not by #81.
  test('uses light text on /contato', async ({ page }) => {
    await mockMusic(page, MANIFEST);
    await page.goto('/contato');
    await expectMusicState(page, MUSIC_SHOWN);
    await expect(player(page)).toBeVisible();
    await expect(player(page)).toHaveCSS('color', 'rgb(245, 245, 240)');
  });
});
