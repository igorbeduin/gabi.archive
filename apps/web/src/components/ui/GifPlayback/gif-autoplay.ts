/**
 * Toque contínuo, em loop, de um `GifPlayback`, sem depender do scroll: o retrato central e a
 * flor da polaroid da Home (#386, #845).
 *
 * Para não pesar o carregamento (#550), a decodificação só começa depois do `load` da página, num
 * momento ocioso, com o poster visível até o primeiro quadro. Com `prefers-reduced-motion: reduce`
 * fica parado no poster, e pausa enquanto a aba está oculta (volta ao voltar a aba).
 *
 * Mexe só no `data-gif-playing` do wrapper, que vale antes e depois do bind do `GifPlayback`:
 * antes, é o estado inicial que ele lê; depois, o MutationObserver dele aplica a troca.
 */

/** Teto de espera do `requestIdleCallback` antes de começar a decodificar. */
export const GIF_AUTOPLAY_IDLE_TIMEOUT_MS = 2000;
/** Atraso usado quando o navegador não tem `requestIdleCallback` (Safari). */
export const GIF_AUTOPLAY_FALLBACK_DELAY_MS = 200;

/**
 * Liga o toque contínuo do `GifPlayback` em `playback` (o elemento `[data-gif-playback]`).
 * Devolve a limpeza, que tira os listeners e cancela o início ainda agendado; quem chama a
 * registra no `astro:before-swap` (`AGENTS.md`, "Ciclo de vida do GSAP").
 */
export function bindGifAutoplay(playback: HTMLElement): () => void {
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let ready = false;
  let idleId: number | undefined;
  let timeoutId: ReturnType<typeof setTimeout> | undefined;

  const sync = () => {
    const playing = ready && !reducedMotion.matches && document.visibilityState === 'visible';
    const next = String(playing);
    if (playback.dataset.gifPlaying !== next) {
      playback.dataset.gifPlaying = next;
    }
  };

  const start = () => {
    idleId = undefined;
    timeoutId = undefined;
    ready = true;
    sync();
  };

  const scheduleStart = () => {
    window.removeEventListener('load', scheduleStart);
    if (typeof window.requestIdleCallback === 'function') {
      idleId = window.requestIdleCallback(start, { timeout: GIF_AUTOPLAY_IDLE_TIMEOUT_MS });
    } else {
      timeoutId = setTimeout(start, GIF_AUTOPLAY_FALLBACK_DELAY_MS);
    }
  };

  if (document.readyState === 'complete') {
    scheduleStart();
  } else {
    window.addEventListener('load', scheduleStart);
  }

  document.addEventListener('visibilitychange', sync);
  reducedMotion.addEventListener('change', sync);

  return () => {
    window.removeEventListener('load', scheduleStart);
    if (idleId !== undefined) {
      window.cancelIdleCallback(idleId);
    }
    if (timeoutId !== undefined) {
      clearTimeout(timeoutId);
    }
    document.removeEventListener('visibilitychange', sync);
    reducedMotion.removeEventListener('change', sync);
  };
}
