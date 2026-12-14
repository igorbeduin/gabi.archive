// Vídeo no Acervo (#814) no manifesto servido aos E2E, pelo `catalog-server.mjs`, só enquanto o
// projeto `archive-video` do `playwright.config.ts` (em série, antes dos outros) o liga. O fixture do
// git não tem vídeo: as outras specs do Acervo contam e medem as `<img>` da fila e do Lightbox.

/** `GET` liga o vídeo (`?on=1`) ou, sem `on`, volta ao fixture. */
export const ARCHIVE_VIDEO_PATH = '/__e2e/archive-video';

/** A peça que vira vídeo: a primeira da fila (a primeira da fileira de cima). */
export const VIDEO_PIECE = 'projetopessoal-camisetacavalo';

/** As keys do teste: principal em vídeo, auxiliar em vídeo e auxiliar em imagem, nessa ordem. */
export const VIDEO_KEYS = {
  main: 'archive/projetopessoal-camisetacavalo-e2e.webm',
  extraVideo: 'archive/projetopessoal-camisetacavalo-aux-e2e.mp4',
  extraImage: 'archive/projetopessoal-camisetacavalo-aux-e2e',
};

/**
 * O manifesto do Acervo com a primeira peça em vídeo, como o admin grava (#814): a key é o objeto,
 * sem `ext`, `formats` nem `copies`, e a proporção do arquivo do teste (`r2-video-16x10.webm`).
 */
export function withArchiveVideo(manifest) {
  const { ext: _ext, formats: _formats, copies: _copies, ...piece } = manifest.items[VIDEO_PIECE];
  return {
    ...manifest,
    items: {
      ...manifest.items,
      [VIDEO_PIECE]: {
        ...piece,
        key: VIDEO_KEYS.main,
        width: 1600,
        height: 1000,
        images: [
          { key: VIDEO_KEYS.extraVideo, width: 1600, height: 1000 },
          { key: VIDEO_KEYS.extraImage, width: 1080, height: 1350, ext: 'jpg', formats: [] },
        ],
      },
    },
  };
}
