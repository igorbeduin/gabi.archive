import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { expect } from './test';

/**
 * Ajudantes dos E2E do canto superior direito (#539, #707): a playlist mockada que faz o
 * alto-falante aparecer (a fileira mais larga) e o fim da área reservada da flor (#364).
 */

const SILENCE = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'silence.mp3'));

const MUSIC_MANIFEST = {
  version: 1,
  catalog: 'music',
  mode: 'loop',
  order: ['lullaby'],
  items: { lullaby: { id: 'lullaby', key: 'music/lullaby.mp3', title: 'Lullaby', ext: 'mp3' } },
};

export type MusicMode = 'paused' | 'waiting' | 'playing' | 'none';

/**
 * Playlist mockada, antes do `goto`. `paused`: preferência gravada; `waiting`: autoplay bloqueado;
 * `playing`: `play()` resolve sem tocar de verdade (o estado é o que importa); `none`: sem playlist.
 */
export async function mockMusic(page: Page, mode: MusicMode) {
  if (mode === 'none') {
    await page.route('**/catalogs/music.manifest.json', (route) =>
      route.fulfill({ status: 404, body: 'missing' })
    );
    return;
  }
  await page.addInitScript((m) => {
    if (m === 'paused') {
      try {
        localStorage.setItem('gabi-music', 'paused');
      } catch {
        // sem storage o teste do pausado falha na asserção do estado, não aqui
      }
    }
    if (m === 'waiting') {
      HTMLMediaElement.prototype.play = () =>
        Promise.reject(new DOMException('autoplay bloqueado no teste', 'NotAllowedError'));
    }
    if (m === 'playing') {
      HTMLMediaElement.prototype.play = () => Promise.resolve();
    }
  }, mode);
  await page.route('**/catalogs/music.manifest.json', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'Access-Control-Allow-Origin': '*' },
      body: JSON.stringify(MUSIC_MANIFEST),
    })
  );
  await page.route('**/music/*.mp3*', (route) =>
    route.fulfill({ status: 200, contentType: 'audio/mpeg', body: SILENCE })
  );
}

/**
 * Teto da espera do player de música sair de `hidden` depois de abrir a página (#750). Entre o
 * `load` e o estado há uma cadeia de esperas, de propósito fora do caminho crítico (#550): um quadro
 * e um `requestIdleCallback` de até 2 s (`scheduleEffect`), o módulo do player baixado sob demanda,
 * mais um `requestIdleCallback` (sem teto) no `mountMusicPlayer` e a busca da playlist. Com a
 * máquina carregada (load 12 a 23), a cadeia passou dos 5 s do `expect` (#750, #738). 20 s cobre
 * a carga sem esconder defeito: um player que nunca sai de `hidden` continua reprovando.
 */
export const MUSIC_READY_TIMEOUT = 20_000;

/** Estados em que o player aparece (o `hidden` some). */
export const MUSIC_SHOWN = /^(waiting|playing|paused)$/;

/** Espera o player de música chegar a `state`, com o teto de `MUSIC_READY_TIMEOUT` (#750). */
export async function expectMusicState(page: Page, state: string | RegExp) {
  await expect(page.locator('[data-music-player]')).toHaveAttribute('data-state', state, {
    timeout: MUSIC_READY_TIMEOUT,
  });
}

/**
 * Fim da área reservada da flor do menu na fileira do canto (#364): o fim do botão da flor mais a
 * folga de 16 px. Com a flor embaixo (celular em retrato, #903), a fileira tem a largura toda: 0.
 */
export const flowerReserveEnd = (page: Page) =>
  page.locator('#nav-trigger').evaluate((el) => {
    const flower = el.getBoundingClientRect();
    return flower.top > innerHeight / 2 ? 0 : flower.right + 16;
  });
