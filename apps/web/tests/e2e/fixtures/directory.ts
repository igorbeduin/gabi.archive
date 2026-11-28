import type { Locator, Page } from '@playwright/test';
import { test } from './test';

/**
 * Acrescenta cópias da última linha da lista de Branding ou Trabalhos (`.directory`) até ela ter
 * `count` linhas. A lista é só CSS, então as cópias valem como cases a mais (#469, #540).
 */
export async function growList(page: Page, count: number): Promise<void> {
  await page.locator('.directory').evaluate((list, n) => {
    const rows = list.querySelectorAll(':scope > .video-hover-trigger');
    const last = rows[rows.length - 1];
    for (let i = rows.length; i < n; i++) {
      list.appendChild(last.cloneNode(true));
    }
  }, count);
}

/**
 * Passa o mouse num card da lista e espera o fundo (`#global-bg-video`) mostrar a mídia dele já
 * baixada (#650).
 *
 * Nos `@r2-media` a mídia vem do R2 real, e o download não tem prazo previsível (r2.dev lento,
 * rede ocupada). Quem mede o que acontece depois do hover, como o `data-hover-bg` do contraste do
 * "voltar", espera primeiro este estado: assim o prazo do `expect` seguinte cobre o import do
 * `hover-luminance`, a amostra (o `fetch` dela limitado a 1,5 s) e a decodificação, não o download
 * da mídia do fundo.
 *
 * A espera não tem prazo próprio: vale o do teste. Se a mídia não carregar, o fundo volta a ficar
 * sem `src` e o teste falha no prazo dele.
 */
export async function hoverUntilMediaLoaded(page: Page, trigger: Locator): Promise<void> {
  const src = await trigger.getAttribute('data-video-src');
  if (!src) {
    throw new Error('hoverUntilMediaLoaded: o card não tem data-video-src');
  }
  await trigger.hover();
  const path = new URL(src, 'http://localhost').pathname;
  await test.step(`espera a mídia do hover ${path} terminar de baixar`, async () => {
    await page.waitForFunction((requested) => {
      const bg = document.getElementById('global-bg-video');
      if (!(bg instanceof HTMLImageElement) || !bg.src || !bg.complete || bg.naturalWidth === 0) {
        return false;
      }
      // A variante `?cors=1` (`hover-background-media.ts`) tem o mesmo caminho.
      return new URL(bg.src).pathname === new URL(requested, window.location.href).pathname;
    }, src);
  });
}
