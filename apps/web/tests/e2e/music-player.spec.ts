import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { contrastRatio, relativeLuminance } from '@gabi/catalog';
import { expectMusicState, MUSIC_READY_TIMEOUT, MUSIC_SHOWN } from './fixtures/corner';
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
  // Sai do `pending` (lugar reservado, #581) só quando o `start()` trata a resposta.
  await expect(player(page)).not.toHaveAttribute('data-state', 'pending');
}

const player = (page: Page) => page.locator('[data-music-player]');
const toggle = (page: Page) => page.locator('[data-music-toggle]');

test.describe('Music player (#39)', () => {
  test('stays hidden when there is no playlist in R2', async ({ page }) => {
    await mockMusic(page, null);
    await gotoAndAwaitManifest(page, '/about');
    // O `toBeHidden` passaria também no `pending`, invisível mas com o lugar reservado (#581).
    await expect(player(page)).toHaveAttribute('data-state', 'hidden');
    await expect(player(page)).toHaveCSS('display', 'none');
  });

  test('stays hidden for an empty playlist', async ({ page }) => {
    await mockMusic(page, { ...MANIFEST, order: [], items: {} });
    await gotoAndAwaitManifest(page, '/about');
    await expect(player(page)).toHaveAttribute('data-state', 'hidden');
    await expect(player(page)).toHaveCSS('display', 'none');
  });

  // #581: o lugar reservado (`pending`) nunca fica vazio para sempre.
  test('skips a missing first track and leaves the reserved slot', async ({ page }) => {
    await mockMusic(page, MANIFEST);
    // Registrada depois, responde antes da do `mockMusic`: a 1ª faixa não existe no R2.
    await page.route('**/music/lullaby.mp3*', (route) =>
      route.fulfill({ status: 404, body: 'missing' })
    );
    await page.goto('/about');
    // O Chromium do Playwright libera o autoplay: a 1ª faixa dá 404 e a 2ª toca. Com o autoplay
    // bloqueado, o `play()` rejeitaria antes de carregar a 1ª (`preload = 'none'`), sem testar o pulo.
    await expectMusicState(page, 'playing');
    await expect(toggle(page)).toHaveAttribute('title', 'Kawaii 8bit');
  });

  // #581: antes da playlist, o lugar reservado fica fora do Tab e da árvore de acessibilidade.
  test('keeps the reserved slot out of the accessibility tree while pending', async ({ page }) => {
    // A playlist nunca responde: o player fica no `pending` do SSR.
    await page.route('**/catalogs/music.manifest.json', () => {});
    await page.goto('/about');
    await expect(player(page)).toHaveAttribute('data-state', 'pending');
    await expect(page.getByRole('button', { name: 'Música' })).toHaveCount(0);
    await expect(toggle(page)).toHaveAttribute('aria-pressed', 'false');
  });

  test('shows the control paused when play() fails for another reason', async ({ page }) => {
    await page.addInitScript(() => {
      HTMLMediaElement.prototype.play = () =>
        Promise.reject(new DOMException('interrompido no teste', 'AbortError'));
    });
    await mockMusic(page, MANIFEST);
    await page.goto('/about');
    await expectMusicState(page, 'paused');
    await expect(player(page)).toBeVisible();
  });

  test('closes the reserved slot when the player module fails to load', async ({ page }) => {
    await mockMusic(page, MANIFEST);
    await page.route('**/_astro/music-player.*.js', (route) => route.abort());
    const chunk = page.waitForRequest('**/_astro/music-player.*.js');
    await page.goto('/about');
    // Um gesto adianta o `scheduleEffect` (#550), que pede o módulo.
    await page.mouse.click(2, 600);
    await chunk;
    await expect(player(page)).toHaveAttribute('data-state', 'hidden', {
      timeout: MUSIC_READY_TIMEOUT,
    });
    await expect(player(page)).toHaveCSS('display', 'none');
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
    // Botão alternável (#559): nome fixo, estado só no `aria-pressed`.
    await expect(toggle(page)).toHaveAccessibleName('Música');
    await expect(toggle(page)).toHaveAttribute('aria-pressed', 'false');

    await page.reload();
    await expectMusicState(page, 'paused');
    expect(await page.evaluate(() => localStorage.getItem('gabi-music'))).toBe('paused');
  });

  // #771: no hover do case com cor de destaque (o 3º do fixture), o alto-falante fica na cor dele,
  // como o "voltar"; sem cor, na do texto da página. Nada de halo nem da troca por luminância.
  test('follows voltar to the case accent color on hover (#771)', async ({ page, isMobile }) => {
    test.skip(isMobile, 'directory hover is desktop-only');
    await mockMusic(page, MANIFEST);
    await page.goto('/branding');
    await expectMusicState(page, MUSIC_SHOWN);
    await expect(player(page)).toBeVisible();
    await expect(player(page)).toHaveCSS('color', 'rgb(26, 26, 26)');

    await page.locator('.video-hover-trigger').nth(2).hover();
    await expect(player(page)).toHaveCSS('color', 'rgb(255, 209, 102)');
    await expect(page.locator('#return-button')).toHaveCSS('color', 'rgb(255, 209, 102)');
    await expect(player(page)).toHaveCSS('filter', 'none');

    await page.mouse.move(2, 2);
    await expect(player(page)).toHaveCSS('color', 'rgb(26, 26, 26)');
  });

  test('stays dark on a case without accent color (leticia)', async ({ page, isMobile }) => {
    test.skip(isMobile, 'directory hover is desktop-only');
    await mockMusic(page, MANIFEST);
    await page.goto('/branding');
    await expectMusicState(page, MUSIC_SHOWN);
    await expect(player(page)).toBeVisible();

    await page.locator('.video-hover-trigger').nth(1).hover();
    await expect(page.locator('.directory')).toHaveClass(/\bhas-bg\b/);
    await expect(player(page)).toHaveCSS('color', 'rgb(26, 26, 26)');
  });

  test('keeps following voltar after a client-side navigation', async ({ page, isMobile }) => {
    test.skip(isMobile, 'drawer navigation and hover are desktop-only here');
    await mockMusic(page, MANIFEST);
    await page.goto('/trabalhos');
    await expectMusicState(page, MUSIC_SHOWN);
    await expect(player(page)).toBeVisible();

    await page.locator('#nav-trigger').click();
    await page.locator('.nav-drawer__link[href="/branding"]').click();
    await expect(page).toHaveURL(/\/branding/);

    await page.locator('.video-hover-trigger').nth(2).hover();
    await expect(player(page)).toHaveCSS('color', 'rgb(255, 209, 102)');
    await expect(page.locator('#return-button')).toHaveCSS('color', 'rgb(255, 209, 102)');

    await page.mouse.move(2, 2);
    await expect(player(page)).toHaveCSS('color', 'rgb(26, 26, 26)');
    await expect(page.locator('#return-button')).toHaveCSS('color', 'rgb(26, 26, 26)');
  });

  // Guarda: no Contato (preto puro, #627) o player fica no rosa dos links da página (#800), herdado
  // da fileira do canto e não do #81, e continua legível sobre o preto (AA, ≥ 4,5:1).
  test('/contato: o player em rosa, como os links, e legível sobre o preto', async ({ page }) => {
    await mockMusic(page, MANIFEST);
    await page.goto('/contato');
    await expectMusicState(page, MUSIC_SHOWN);
    await expect(player(page)).toBeVisible();
    const pink = await page
      .locator('.contato-card__link')
      .first()
      .evaluate((el) => getComputedStyle(el).color);
    await expect(player(page)).toHaveCSS('color', pink);
    const [r, g, b] = (pink.match(/\d+/g) ?? []).map(Number);
    const ratio = contrastRatio(relativeLuminance(r, g, b), relativeLuminance(0, 0, 0));
    expect(ratio, `${pink} sobre o preto: ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5);
  });
});
