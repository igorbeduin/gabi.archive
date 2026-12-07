/**
 * Contraste dos controles do canto superior direito ("voltar", casinha,
 * idioma e música) sobre a mídia de hover das listagens (#81).
 *
 * Cada controle tem a sua amostra, o retângulo dele (#757), e recebe o seu
 * `data-hover-bg` (`dark` | `light`); o CSS de cada um decide a cor. Até a
 * #757 a fileira inteira (#539) dividia uma amostra só, a união dos
 * retângulos: no desktop ela cobre 160 px de 1280 e cai num fundo só, mas no
 * celular cobre 145 px de 393 e passa por cima de fundos diferentes. Na
 * Langart o "voltar" fica no creme e a casinha e o globo no preto, e nenhuma
 * cor única serve aos três; na Leticia a média da fileira dava "clara" com o
 * "voltar" no vinho (texto escuro a 2,3:1, sem contar o halo). As amostras
 * saem de uma decodificação só da mídia (`areHoverRegionsDark`).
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
    const { areHoverRegionsDark } = luminance;
    const rects = targets.map((el) => el.getBoundingClientRect());
    // O player escondido (0×0) fica com a amostra da fileira visível: se a
    // playlist carregar no meio do hover, ele já aparece na cor certa.
    const row = unionRect(rects);
    const darks = await areHoverRegionsDark(src, {
      viewWidth: window.innerWidth,
      viewHeight: window.innerHeight,
      regions: rects.map((rect) => (rect.width > 0 && rect.height > 0 ? rect : row)),
    });
    if (current !== token) {
      return;
    }
    targets.forEach((el, index) => {
      el.dataset.hoverBg = darks[index] ? 'dark' : 'light';
    });
  }

  window.addEventListener('video-play', handlePlay);
  window.addEventListener('video-stop', clear);
  document.addEventListener('astro:before-preparation', clear);
}
