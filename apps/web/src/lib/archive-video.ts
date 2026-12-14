/**
 * Reprodução dos vídeos do Acervo (#814), na fila e no Lightbox. Decisão do dono (10/12/2026):
 * igual ao Showcase (`ShowcaseMedia`, `<video autoplay muted loop playsinline>`, sem controles); com
 * `prefers-reduced-motion: reduce`, o vídeo não toca sozinho e fica parado no 1º quadro. Sem pôster:
 * quem mostra o 1º quadro é o próprio navegador.
 *
 * O `autoplay` não sai no HTML: ele começaria a tocar antes de o script saber da preferência. O
 * script liga a reprodução (o `autoplay` e o `play()`) só sem movimento reduzido, e acompanha a troca
 * da preferência com a página aberta.
 */

export const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

/** Atributo dos vídeos do Acervo que este módulo controla. */
export const ARCHIVE_VIDEO_SELECTOR = 'video[data-archive-video]';

/** Toca (sem movimento reduzido) ou para no 1º quadro (com ele). */
export function syncArchiveVideo(video: HTMLVideoElement, reducedMotion: boolean): void {
  // Mudo sempre: o navegador só deixa tocar sozinho o vídeo sem som.
  video.muted = true;
  video.defaultMuted = true;
  if (reducedMotion) {
    video.autoplay = false;
    video.pause();
    video.currentTime = 0;
    return;
  }
  video.autoplay = true;
  // Recusado (aba oculta, economia de dados): fica parado no 1º quadro, sem erro na página.
  video.play()?.catch(() => {});
}

/** Os vídeos do Acervo dentro de `root`, pela preferência atual. */
export function syncArchiveVideos(root: ParentNode, reducedMotion: boolean): void {
  for (const video of root.querySelectorAll<HTMLVideoElement>(ARCHIVE_VIDEO_SELECTOR)) {
    syncArchiveVideo(video, reducedMotion);
  }
}

/** Para todos os vídeos do Acervo dentro de `root` (o Lightbox fechado não toca por trás). */
export function pauseArchiveVideos(root: ParentNode): void {
  for (const video of root.querySelectorAll<HTMLVideoElement>(ARCHIVE_VIDEO_SELECTOR)) {
    video.pause();
  }
}

/**
 * O 1º quadro (#814): sem pôster e com `preload="metadata"`, o Safari do iOS não pinta quadro
 * nenhum. O fragmento de mídia o faz buscar e mostrar o começo do vídeo, sem mudar o objeto.
 */
export const FIRST_FRAME_FRAGMENT = '#t=0.001';

/** A URL do vídeo com o fragmento do 1º quadro. */
export function withFirstFrame(url: string): string {
  return `${url}${FIRST_FRAME_FRAGMENT}`;
}

/**
 * Liga os vídeos de `root` e acompanha a troca de `prefers-reduced-motion`. Só toca o vídeo que está
 * na tela: o que sai dela (ou nem entrou) fica pausado, para a fila não baixar e decodificar todos
 * os vídeos de uma vez (as imagens da fila são preguiçosas). Sem `IntersectionObserver`, todos
 * contam como visíveis. Devolve a limpeza, que quem chama faz no `astro:before-swap` (os listeners
 * sobrevivem à troca de rota).
 */
export function watchArchiveVideos(
  root: ParentNode,
  media: MediaQueryList = window.matchMedia(REDUCED_MOTION_QUERY)
): () => void {
  const videos = [...root.querySelectorAll<HTMLVideoElement>(ARCHIVE_VIDEO_SELECTOR)];
  const canObserve = typeof IntersectionObserver !== 'undefined';
  const visible = new Set<HTMLVideoElement>(canObserve ? [] : videos);
  const syncOne = (video: HTMLVideoElement) => {
    if (media.matches || visible.has(video)) {
      syncArchiveVideo(video, media.matches);
    } else {
      video.pause();
    }
  };
  const sync = () => {
    for (const video of videos) {
      syncOne(video);
    }
  };
  const observer = canObserve
    ? new IntersectionObserver((entries) => {
        for (const entry of entries) {
          const video = entry.target as HTMLVideoElement;
          if (entry.isIntersecting) {
            visible.add(video);
          } else {
            visible.delete(video);
          }
          syncOne(video);
        }
      })
    : null;
  for (const video of videos) {
    observer?.observe(video);
  }
  sync();
  media.addEventListener('change', sync);
  return () => {
    observer?.disconnect();
    media.removeEventListener('change', sync);
  };
}
