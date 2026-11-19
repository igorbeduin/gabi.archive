/**
 * Contraste dos controles do canto superior direito ("voltar", idioma e
 * música) sobre a mídia de hover das listagens (#81).
 *
 * Os controles ficam na mesma fileira do canto (#539), então compartilham uma
 * única amostra: a união dos retângulos visíveis. Cada controle recebe o
 * mesmo `data-hover-bg` (`dark` | `light`) e o CSS de cada um decide a cor.
 *
 * A amostra da mídia (`hover-luminance`, com o leitor de imagem CORS) só é baixada no primeiro
 * hover (#550): o "voltar" persiste em toda página e não a puxa mais na carga.
 */

// O módulo é singleton; o `<html>` perde os atributos na View Transition,
// então a trava não pode morar no dataset dele.
let bound = false;

export type RectLike = Pick<DOMRect, 'x' | 'y' | 'width' | 'height'>;

/** Union of the non-empty rects (hidden controls measure 0×0), or null. */
export function unionRect(rects: readonly RectLike[]): RectLike | null {
  const visible = rects.filter((r) => r.width > 0 && r.height > 0);
  if (visible.length === 0) {
    return null;
  }
  const left = Math.min(...visible.map((r) => r.x));
  const top = Math.min(...visible.map((r) => r.y));
  const right = Math.max(...visible.map((r) => r.x + r.width));
  const bottom = Math.max(...visible.map((r) => r.y + r.height));
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/**
 * Liga o contraste uma única vez (os controles têm `transition:persist`).
 * `getTargets` é chamado a cada hover para pegar os nós vivos.
 * Token evita aplicar o resultado de um hover que já saiu.
 */
export function bindHoverContrast(getTargets: () => HTMLElement[]): void {
  if (bound) {
    return;
  }
  bound = true;

  let token = 0;

  function clear() {
    token += 1;
    for (const el of getTargets()) {
      el.removeAttribute('data-hover-bg');
    }
  }

  async function handlePlay(e: Event) {
    const src = (e as CustomEvent<{ src: string }>).detail?.src;
    if (!src) {
      return;
    }
    token += 1;
    const current = token;
    const targets = getTargets();
    let luminance: typeof import('./hover-luminance');
    try {
      luminance = await import('./hover-luminance');
    } catch {
      // Sem o módulo (rede), os controles ficam na cor de sempre neste hover.
      return;
    }
    if (current !== token) {
      return;
    }
    const { isHoverBackgroundDark } = luminance;
    const dark = await isHoverBackgroundDark(src, {
      viewWidth: window.innerWidth,
      viewHeight: window.innerHeight,
      region: unionRect(targets.map((el) => el.getBoundingClientRect())),
    });
    if (current !== token) {
      return;
    }
    // O player escondido fica fora da amostra (0×0), mas recebe o atributo:
    // se a playlist carregar no meio do hover, ele já aparece na cor certa.
    for (const el of targets) {
      el.dataset.hoverBg = dark ? 'dark' : 'light';
    }
  }

  window.addEventListener('video-play', handlePlay);
  window.addEventListener('video-stop', clear);
  document.addEventListener('astro:before-preparation', clear);
}
