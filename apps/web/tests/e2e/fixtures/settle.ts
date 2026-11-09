import type { Page } from '@playwright/test';
import { expect } from './test';

/**
 * Página pronta para medir ou capturar: rede ociosa e fontes carregadas (#304). Nenhuma página tem
 * animação de entrada (os tweens do GSAP só rodam com scroll, hover ou menu), então não há o que
 * esperar além disso.
 */
export async function settlePage(page: Page) {
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => document.fonts.ready);
}

/**
 * Home pronta: além de `settlePage`, o init da Home terminou. O `tryInitHome` é síncrono e grava o
 * `data-debug-active` por último (`applyDebugMode`), depois de ligar seções, textos e colagem.
 */
export async function settleHome(page: Page) {
  await settlePage(page);
  await expect(page.locator('#home-container')).toHaveAttribute(
    'data-debug-active',
    /^(true|false)$/
  );
}
