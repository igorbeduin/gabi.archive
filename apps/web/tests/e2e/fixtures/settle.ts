import type { Page } from '@playwright/test';
import { expect } from './test';

/**
 * Página pronta para medir ou capturar: rede ociosa e fontes carregadas (#304). Nenhuma página tem
 * tween de entrada do GSAP (só rodam com scroll, hover ou menu); o pulso CSS do placeholder do
 * `ResponsiveImage` some quando a imagem carrega, e o `networkidle` cobre as imagens.
 */
export async function settlePage(page: Page) {
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => document.fonts.ready);
}

/**
 * Home pronta: além de `settlePage`, o init da Home rodou. O `tryInitHome` é síncrono (seções,
 * textos, colagem e modo debug na mesma tarefa), e o `data-home-section-bound` só existe depois
 * dele: o SSR não o renderiza.
 */
export async function settleHome(page: Page) {
  await settlePage(page);
  await expect(page.locator('[data-home-section-bound="true"]').first()).toBeAttached();
}

/**
 * Espera os tweens do scroll da Home (tilt, rotação e chaveiro) assentarem: o GSAP muda o
 * `transform` a cada quadro enquanto anima, então dois quadros seguidos iguais = parado.
 */
export async function settleScrollTweens(page: Page) {
  await page.waitForFunction(
    () => {
      const state = window as Window & { __scrollTweenSnapshot?: string };
      const snapshot = Array.from(
        document.querySelectorAll('[data-scroll-tilt], [data-scroll-rotate], [data-home-chaveiro]')
      )
        .map((el) => getComputedStyle(el).transform)
        .join('|');
      const still = snapshot === state.__scrollTweenSnapshot;
      state.__scrollTweenSnapshot = snapshot;
      return still;
    },
    undefined,
    { polling: 'raf' }
  );
}
