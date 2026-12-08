import type { Locator, Page } from '@playwright/test';
import sharp from 'sharp';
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
 * rede ocupada). Quem mede o que acontece depois do hover espera primeiro este estado: assim o
 * prazo do `expect` seguinte cobre só o que vem depois da mídia, não o download dela.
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
      // Pelo caminho: uma query na URL (como a antiga variante `?cors=1`, até a #771) não engana.
      return new URL(bg.src).pathname === new URL(requested, window.location.href).pathname;
    }, src);
  });
}

/**
 * Começo e fim horizontal do texto visível de cada elemento de `locator` (número, título, rótulo de
 * uma linha da lista), pelas caixas de `Range` dos nós de texto: sem o halo (`.halo-title__halo`)
 * nem o texto para leitores de tela (`.visually-hidden`). Mesma medida para todas as specs das
 * listas (#719, #775).
 */
export async function textInk(locator: Locator): Promise<{ left: number; right: number }[]> {
  return locator.evaluateAll((els) =>
    els.map((el) => {
      const rects: DOMRect[] = [];
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (
          !node.parentElement ||
          node.parentElement.closest('.visually-hidden, .halo-title__halo')
        ) {
          continue;
        }
        if (!node.textContent?.trim()) {
          continue;
        }
        const range = document.createRange();
        range.selectNodeContents(node);
        rects.push(...Array.from(range.getClientRects()));
      }
      return {
        left: Math.min(...rects.map((r) => r.left)),
        right: Math.max(...rects.map((r) => r.right)),
      };
    })
  );
}

/** Px escuro (tinta) num print em tons de cinza: o mesmo limiar em todas as specs das listas. */
const INK_THRESHOLD = 128;

/**
 * Caixa da tinta (px escuros) num recorte da tela, em px da página; `null` sem tinta. O print vem
 * em px do aparelho (2× no Desktop Safari) e volta para px da página.
 */
export async function pixelInk(
  page: Page,
  clip: { x: number; y: number; width: number; height: number }
): Promise<{ left: number; right: number; top: number; bottom: number } | null> {
  const png = await page.screenshot({ clip, animations: 'disabled' });
  const { data, info } = await sharp(png).greyscale().raw().toBuffer({ resolveWithObject: true });
  const dark = (x: number, y: number) => data[y * info.width + x] < INK_THRESHOLD;
  const rows = Array.from({ length: info.height }, (_, y) =>
    Array.from({ length: info.width }, (_, x) => dark(x, y)).some(Boolean)
  );
  const cols = Array.from({ length: info.width }, (_, x) =>
    Array.from({ length: info.height }, (_, y) => dark(x, y)).some(Boolean)
  );
  if (!rows.includes(true)) {
    return null;
  }
  const scale = info.width / clip.width;
  return {
    left: clip.x + cols.indexOf(true) / scale,
    right: clip.x + (cols.lastIndexOf(true) + 1) / scale,
    top: clip.y + rows.indexOf(true) / scale,
    bottom: clip.y + (rows.lastIndexOf(true) + 1) / scale,
  };
}
