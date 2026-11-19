/**
 * Fundo da mídia contida do Showcase (#528, decisão do dono de 18/11/2026): a área que sobra em
 * volta de uma mídia contida mostra a própria mídia, ampliada e desfocada, nunca o cinza da página.
 *
 * A miniatura sai da mídia que já está na página: a mídia é desenhada **uma vez** numa miniatura de
 * `BACKDROP_WIDTH` px de largura (altura proporcional). Nada é lido de volta de canvas nenhum (sem
 * `getImageData` nem `toDataURL`), então desenhar mídia de outra origem (o R2) só marca o canvas
 * como "sujo": sem CORS e sem baixar o arquivo de novo. Fica de fora, de propósito: um segundo
 * `<video>` com a mesma `src` (o WebKit baixa de novo, bug 236213) e redesenhar a cada quadro.
 *
 * O desfoque e as cores do visual aprovado (`blur(36px) brightness(0.8) saturate(1.1)`) ficam
 * gravados nos pixels do canvas visível, uma vez, e não num `filter` do CSS: um `filter` no canvas
 * é refeito a cada quadro pintado (troca de seção, vídeo tocando). Na medição da #528, sem GPU
 * (Chromium e Firefox headless), a troca de seção caiu de ~45–55 para ~5–25 quadros por segundo
 * com ele, e fica em ~30–38 assim; com GPU, os dois ficam em 60. O canvas visível tem
 * `BACKDROP_SCALE` vezes a miniatura, ampliada em passos de 2× com suavização alta, e o desfoque é
 * o de 36 px na tela, convertido para os pixels do canvas pelo tamanho da caixa **no momento do
 * desenho**. Não há redesenho no resize nem na rotação: depois deles, o desfoque fica um pouco mais
 * forte ou mais fraco que 36 px, o que num fundo borrado não se nota.
 *
 * Safari: sem `filter` no contexto 2D, o desfoque e a saturação vão para um `filter` fixo no estilo
 * do canvas (nunca animado), e o escurecimento continua gravado nos pixels. Lá a composição é na
 * GPU, e o custo por quadro medido sem GPU não vale.
 */
import type { Size } from './showcase-fit';

/** Largura da miniatura da mídia, em px (o visual aprovado no protótipo). */
export const BACKDROP_WIDTH = 32;
/** O canvas visível tem 4× a miniatura (128 px de largura): ampliada em dois passos de 2×. */
export const BACKDROP_SCALE = 4;
/**
 * Teto da altura da miniatura (#528): uma mídia muito estreita e alta não vira canvas gigante. O
 * `object-fit: cover` esconde a proporção trocada num fundo borrado.
 */
export const BACKDROP_MAX_HEIGHT = 128;
/** O desfoque do visual aprovado, em px da tela. */
export const BACKDROP_BLUR_PX = 36;
/**
 * O canvas passa a caixa em 80 px de cada lado (`$showcase-backdrop-bleed` no CSS do
 * `ShowcaseMedia`; os dois mudam juntos): a borda borrada fica fora da tela.
 */
export const BACKDROP_BLEED_PX = 80;
/** `brightness(0.8)`: o preto a 20% por cima deixa cada canal em 0,8 do valor, em todo navegador. */
export const BACKDROP_DARKEN = 'rgba(0, 0, 0, 0.2)';
/** O quadro do vídeo sai depois de ele tocar até `min(1 s, 10% da duração)`: o 1º costuma ser preto. */
export const VIDEO_BACKDROP_MAX_TIME = 1;
export const VIDEO_BACKDROP_FRACTION = 0.1;

/**
 * Tamanho da miniatura de uma mídia: `BACKDROP_WIDTH` de largura, altura proporcional até
 * `BACKDROP_MAX_HEIGHT`; `null` sem medida.
 */
export function backdropSize({ width, height }: Size): Size | null {
  if (!(width > 0 && height > 0) || !Number.isFinite(width) || !Number.isFinite(height)) {
    return null;
  }
  return {
    width: BACKDROP_WIDTH,
    height: Math.min(
      BACKDROP_MAX_HEIGHT,
      Math.max(1, Math.round((BACKDROP_WIDTH * height) / width))
    ),
  };
}

/**
 * O desfoque de `BACKDROP_BLUR_PX` na tela, em px do canvas visível (`canvas`), que o CSS amplia
 * com `object-fit: cover` para a caixa mais `BACKDROP_BLEED_PX` de cada lado.
 */
export function backdropBlur(canvas: Size, box: Size): number {
  const scale = Math.max(
    (box.width + 2 * BACKDROP_BLEED_PX) / canvas.width,
    (box.height + 2 * BACKDROP_BLEED_PX) / canvas.height
  );
  return Number.isFinite(scale) && scale > 0 ? BACKDROP_BLUR_PX / scale : 0;
}

/** Instante a partir do qual o quadro do vídeo vale para a miniatura. */
export function videoBackdropTime(duration: number): number {
  return Number.isFinite(duration) && duration > 0
    ? Math.min(VIDEO_BACKDROP_MAX_TIME, duration * VIDEO_BACKDROP_FRACTION)
    : VIDEO_BACKDROP_MAX_TIME;
}

/** A fonte da miniatura, quando ela já tem o quadro certo; senão `null` (tenta de novo depois). */
function backdropSource(box: Element): { source: CanvasImageSource; size: Size } | null {
  const video = box.querySelector('video');
  if (video) {
    const ready =
      video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA &&
      video.currentTime >= videoBackdropTime(video.duration);
    return ready
      ? { source: video, size: { width: video.videoWidth, height: video.videoHeight } }
      : null;
  }
  // Imagem (o `<img>` de dentro do `ResponsiveImage`) ou GIF (o quadro atual).
  const img = box.querySelector('img');
  return img?.complete
    ? { source: img, size: { width: img.naturalWidth, height: img.naturalHeight } }
    : null;
}

/** Um canvas fora da página com `source` desenhada em `width` × `height`. */
function scaledCopy(source: CanvasImageSource, width: number, height: number) {
  const copy = document.createElement('canvas');
  copy.width = width;
  copy.height = height;
  const context = copy.getContext('2d');
  if (context) {
    context.imageSmoothingQuality = 'high';
    context.drawImage(source, 0, 0, width, height);
  }
  return copy;
}

/**
 * Desenha o fundo desfocado da mídia da caixa no canvas `.showcase-media__backdrop`, uma única
 * vez: depois de desenhado (`data-drawn`), nunca mais. Devolve se o canvas já tem o fundo.
 */
export function drawShowcaseBackdrop(box: HTMLElement): boolean {
  const canvas = box.querySelector('canvas.showcase-media__backdrop');
  if (!(canvas instanceof HTMLCanvasElement)) {
    return false;
  }
  if (canvas.dataset.drawn === 'true') {
    return true;
  }
  const media = backdropSource(box);
  const thumb = media && backdropSize(media.size);
  const context = thumb && canvas.getContext('2d');
  if (!(media && thumb && context)) {
    return false;
  }
  // A mídia é desenhada uma vez só, na miniatura; o resto parte dela.
  const small = scaledCopy(media.source, thumb.width, thumb.height);
  const half = scaledCopy(small, thumb.width * 2, thumb.height * 2);
  canvas.width = thumb.width * BACKDROP_SCALE;
  canvas.height = thumb.height * BACKDROP_SCALE;
  context.imageSmoothingQuality = 'high';
  if ('filter' in CanvasRenderingContext2D.prototype) {
    const blur = backdropBlur(canvas, { width: box.clientWidth, height: box.clientHeight });
    context.filter = `blur(${blur.toFixed(2)}px) saturate(1.1)`;
    context.drawImage(half, 0, 0, canvas.width, canvas.height);
    context.filter = 'none';
  } else {
    // Safari: o mesmo desfoque, fixo no estilo do canvas.
    canvas.style.filter = `blur(${BACKDROP_BLUR_PX}px) saturate(1.1)`;
    context.drawImage(half, 0, 0, canvas.width, canvas.height);
  }
  context.fillStyle = BACKDROP_DARKEN;
  context.fillRect(0, 0, canvas.width, canvas.height);
  canvas.dataset.drawn = 'true';
  return true;
}
