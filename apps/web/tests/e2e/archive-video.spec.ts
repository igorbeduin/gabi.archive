import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { ARCHIVE_VIDEO_PATH, VIDEO_KEYS, VIDEO_PIECE } from './fixtures/archive-video.mjs';
import { expect, R2_PUBLIC, test } from './fixtures/test';

/**
 * Vídeo no Acervo (#814), como principal e como auxiliar. Decisão do dono (10/12/2026): toca como no
 * Showcase (sozinho, mudo, em loop, `playsinline`, sem controles) na fila e no Lightbox; com
 * `prefers-reduced-motion`, não toca e fica parado no 1º quadro; sem pôster.
 *
 * O fixture do git não tem vídeo: o servidor do fixture põe a primeira peça em vídeo enquanto esta
 * spec o liga (`archive-video.mjs`). A troca é do servidor inteiro; por isso ela é o projeto
 * `archive-video` do `playwright.config.ts`, em série e antes de todos os outros. O vídeo do R2 é o
 * `r2-video-16x10.webm` local (64 × 40, 2 s), também na key `.mp4`.
 */
test.describe.configure({ mode: 'default' });

const WEBM = readFileSync(join(import.meta.dirname, 'fixtures', 'r2-video-16x10.webm'));

async function setArchiveVideo(on: boolean): Promise<void> {
  const res = await fetch(`http://localhost:4399${ARCHIVE_VIDEO_PATH}${on ? '?on=1' : ''}`);
  expect(res.status, 'vídeo no fixture').toBe(204);
}

test.beforeEach(async ({ page }) => {
  await setArchiveVideo(true);
  // Rota da página: vence a do contexto (`fixtures/test.ts`), que responde 404 a vídeo. O host é o
  // do bucket de mídia (`R2_PUBLIC`, ADR 020); o fragmento `#t=` não chega à requisição.
  await page.route(
    (url) => R2_PUBLIC.test(url.href) && /\.(webm|mp4)$/.test(url.pathname),
    (route) => route.fulfill({ status: 200, contentType: 'video/webm', body: WEBM })
  );
});

test.afterEach(async () => {
  await setArchiveVideo(false);
});

test.use({ viewport: { width: 1920, height: 1080 } });

/** O fragmento que faz o Safari do iOS pintar o 1º quadro sem pôster (`withFirstFrame`). */
const FIRST_FRAME = '#t=0\\.001';

const PIECE = `[data-archive-set] [data-archive-item][data-archive-src$="/archive/${VIDEO_PIECE}-e2e"]`;

/** O estado de reprodução de um `<video>`. */
function playback(video: Locator) {
  return video.evaluate((el: HTMLVideoElement) => ({
    paused: el.paused,
    autoplay: el.autoplay,
    muted: el.muted,
    loop: el.loop,
    controls: el.controls,
    playsInline: el.playsInline,
    currentTime: el.currentTime,
    readyState: el.readyState,
  }));
}

/** Toca de verdade: não pausado e o tempo andando. */
async function expectPlaying(video: Locator) {
  await expect.poll(async () => (await playback(video)).paused).toBe(false);
  await expect.poll(async () => (await playback(video)).currentTime).toBeGreaterThan(0);
  expect(await playback(video)).toMatchObject({
    autoplay: true,
    muted: true,
    loop: true,
    controls: false,
    playsInline: true,
  });
}

/**
 * Parado no 1º quadro: carregado (o quadro está na tela), pausado, no começo. O fragmento
 * `#t=0.001` pode deixar o tempo em 1 ms: ainda é o 1º quadro.
 */
async function expectFirstFrame(video: Locator) {
  await expect.poll(async () => (await playback(video)).readyState).toBeGreaterThanOrEqual(2);
  // Provar que não toca exige deixar o tempo passar: um autoplay indevido andaria o vídeo.
  await video.page().waitForTimeout(400); // espera-fixa: provar que o vídeo não anda sozinho
  const state = await playback(video);
  expect(state).toMatchObject({ paused: true, autoplay: false, muted: true, controls: false });
  expect(state.currentTime).toBeLessThanOrEqual(0.001);
}

async function openPiece(page: Page, selector: string) {
  await page.locator(selector).focus();
  await page.keyboard.press('Enter');
  const dialog = page.locator('[data-archive-lightbox]');
  await expect(dialog).toHaveJSProperty('open', true);
  return dialog;
}

test.describe('Acervo com vídeo (#814), sem movimento reduzido', () => {
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
  });

  test('a fila toca o vídeo, com o título como nome, e a rolagem horizontal continua', async ({
    page,
  }) => {
    await page.goto('/archive');
    const item = page.locator(PIECE);
    const title = (await item.getAttribute('data-archive-title')) ?? '';
    const alt = (await item.getAttribute('data-archive-alt')) ?? '';
    expect(alt).not.toBe('');
    await expect(item).toHaveAttribute('data-archive-ext', 'webm');
    await expect(item.locator('img')).toHaveCount(0);

    const video = item.locator('video[data-archive-video]');
    await expect(video).toHaveAttribute('src', new RegExp(`/${VIDEO_KEYS.main}${FIRST_FRAME}$`));
    await expect(video).toHaveAttribute('aria-label', alt);
    await expect(video).not.toHaveAttribute('poster', /.*/);
    await expectPlaying(video);
    expect(title).not.toBe('');

    // A peça em vídeo ocupa a moldura dela, como a imagem (16:10 dentro da caixa 4:5).
    const frame = await item.locator('.archive-item__image-container').boundingBox();
    const box = await video.boundingBox();
    expect(box?.width).toBeCloseTo(frame?.width ?? 0, 0);
    expect(box?.height).toBeCloseTo(frame?.height ?? 0, 0);

    // A roda sobre o vídeo ainda rola a fila na horizontal (GSAP Observer).
    const gallery = page.locator('#archive-gallery');
    const before = await gallery.evaluate((el) => el.scrollLeft);
    await video.hover();
    await page.mouse.wheel(0, 600);
    await expect.poll(() => gallery.evaluate((el) => el.scrollLeft)).toBeGreaterThan(before);

    // Fora da tela, o vídeo pausa (não baixa nem decodifica à toa); de volta, toca de novo.
    await gallery.evaluate((el) => {
      el.scrollLeft = el.scrollWidth;
    });
    await expect(video).not.toBeInViewport();
    await expect.poll(async () => (await playback(video)).paused).toBe(true);
    await gallery.evaluate((el) => {
      el.scrollLeft = 0;
    });
    await expect(video).toBeInViewport();
    await expectPlaying(video);
  });

  test('o Lightbox toca a principal e a auxiliar em vídeo, e para ao fechar', async ({ page }) => {
    await page.goto('/archive');
    const alt = (await page.locator(PIECE).getAttribute('data-archive-alt')) ?? '';
    const dialog = await openPiece(page, PIECE);

    const main = dialog.locator('[data-archive-lightbox-video]');
    await expect(main).toBeVisible();
    await expect(dialog.locator('[data-archive-lightbox-picture]')).toBeHidden();
    await expect(main).toHaveAttribute('src', new RegExp(`/${VIDEO_KEYS.main}${FIRST_FRAME}$`));
    await expect(main).toHaveAttribute('aria-label', alt);
    await expectPlaying(main);
    // A coluna toma a proporção do vídeo, como a da imagem (#449).
    await expect
      .poll(() => dialog.evaluate((el) => el.style.getPropertyValue('--lightbox-ratio')))
      .toBe('1.6');

    // Auxiliares na ordem do catálogo: o vídeo e depois a imagem, os dois com o título.
    const extras = dialog.locator('[data-archive-lightbox-extra] > *');
    await expect(extras).toHaveCount(2);
    const extraVideo = dialog.locator('[data-archive-lightbox-extra-video]');
    await expect(extras.nth(0)).toHaveAttribute('data-archive-lightbox-extra-video', '');
    await expect(extraVideo).toHaveAttribute(
      'src',
      new RegExp(`/${VIDEO_KEYS.extraVideo}${FIRST_FRAME}$`)
    );
    await expect(extraVideo).toHaveAttribute('aria-label', alt);
    // A auxiliar toca quando aparece na coluna, que rola.
    await extraVideo.scrollIntoViewIfNeeded();
    await expectPlaying(extraVideo);
    await expect(dialog.locator('[data-archive-lightbox-extra-img]')).toHaveAttribute(
      'src',
      new RegExp(`/${VIDEO_KEYS.extraImage}\\.jpg$`)
    );
    await expect(dialog.locator('[data-archive-lightbox-extra-img]')).toHaveAttribute('alt', alt);

    // A coluna de mídia (largura da principal) e a caixa rosa continuam lado a lado (#449).
    const column = await dialog.locator('[data-archive-lightbox-images]').boundingBox();
    const caption = await dialog.locator('[data-archive-lightbox-caption]').boundingBox();
    expect(caption?.x ?? 0).toBeGreaterThanOrEqual((column?.x ?? 0) + (column?.width ?? 0) - 1);

    // A preferência muda com o Lightbox aberto: os vídeos param no lugar.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect.poll(async () => (await playback(main)).paused).toBe(true);
    await expect.poll(async () => (await playback(extraVideo)).paused).toBe(true);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await expectPlaying(main);

    // Fechado, nada toca por trás.
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveJSProperty('open', false);
    expect((await playback(main)).paused).toBe(true);

    // A peça seguinte, de imagem, volta ao `<picture>`; o vídeo sai, sem `src`.
    const imagePiece = '[data-archive-set] [data-archive-src$="/archive/aleste-cartazinbloom"]';
    await openPiece(page, imagePiece);
    await expect(dialog.locator('[data-archive-lightbox-picture]')).toBeVisible();
    await expect(dialog.locator('[data-archive-lightbox-img]')).toHaveAttribute(
      'src',
      /\/archive\/aleste-cartazinbloom\.png$/
    );
    await expect(main).toBeHidden();
    await expect(main).not.toHaveAttribute('src', /.*/);
    await expect(dialog.locator('video')).toHaveCount(1);
  });
});

test.describe('Acervo com vídeo (#814), com movimento reduzido', () => {
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
  });

  test('a fila e o Lightbox mostram o 1º quadro, sem tocar', async ({ page }) => {
    await page.goto('/archive');
    const video = page.locator(`${PIECE} video[data-archive-video]`);
    await expect(video).toHaveAttribute('src', new RegExp(`/${VIDEO_KEYS.main}${FIRST_FRAME}$`));
    await expectFirstFrame(video);

    const dialog = await openPiece(page, PIECE);
    const main = dialog.locator('[data-archive-lightbox-video]');
    await expect(main).toBeVisible();
    await expectFirstFrame(main);
    await expectFirstFrame(dialog.locator('[data-archive-lightbox-extra-video]'));
  });
});
