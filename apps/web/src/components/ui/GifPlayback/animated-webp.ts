/**
 * WebP animado no GifPlayback (#29): lê o tamanho e o tempo de cada quadro direto dos chunks
 * RIFF (`VP8X` e `ANMF`) e decodifica um quadro por vez com o `ImageDecoder` (WebCodecs).
 *
 * Um quadro por vez, e não todos de uma vez como no GIF: 18 quadros de 960 × 960 em RGBA dariam
 * ~66 MB na memória. O `ImageDecoder` já entrega o quadro composto (com alpha), sem o descarte
 * por quadro que o GIF exige.
 */

import type { FrameSource } from './gif-playback';

export type AnimatedWebpInfo = {
  width: number;
  height: number;
  /** Duração de cada quadro, em ms (0 quando o arquivo não diz). */
  delaysMs: number[];
};

/** Teto da largura e da altura declaradas no `VP8X`: o canvas é dimensionado por elas. */
export const MAX_WEBP_SIDE = 4096;

function fourCC(bytes: Uint8Array, offset: number): string {
  return String.fromCharCode(
    bytes[offset] ?? 0,
    bytes[offset + 1] ?? 0,
    bytes[offset + 2] ?? 0,
    bytes[offset + 3] ?? 0
  );
}

function uint24(bytes: Uint8Array, offset: number): number {
  return (bytes[offset] ?? 0) | ((bytes[offset + 1] ?? 0) << 8) | ((bytes[offset + 2] ?? 0) << 16);
}

/** `RIFF….WEBP` nos 12 primeiros bytes. */
export function isWebp(bytes: Uint8Array): boolean {
  return bytes.length >= 12 && fourCC(bytes, 0) === 'RIFF' && fourCC(bytes, 8) === 'WEBP';
}

/** URL que termina em `.webp` (antes de `?` ou `#`). */
export function isWebpUrl(src: string): boolean {
  return /\.webp(?:[?#]|$)/i.test(src);
}

/**
 * Tamanho da tela (`VP8X`) e duração de cada quadro (`ANMF`). Sem `ANMF`, um quadro só.
 * Lança erro se não for WebP, se faltar o `VP8X` (formato estendido, o único com animação) ou se
 * um lado passar de `MAX_WEBP_SIDE`.
 */
export function parseAnimatedWebp(buffer: ArrayBuffer): AnimatedWebpInfo {
  const bytes = new Uint8Array(buffer);
  if (!isWebp(bytes)) {
    throw new Error('WebP: cabeçalho RIFF/WEBP ausente.');
  }

  let width = 0;
  let height = 0;
  const delaysMs: number[] = [];
  let offset = 12;

  while (offset + 8 <= bytes.length) {
    const type = fourCC(bytes, offset);
    const size = uint24(bytes, offset + 4) + (bytes[offset + 7] ?? 0) * 0x1000000;
    const payload = offset + 8;

    if (type === 'VP8X') {
      width = uint24(bytes, payload + 4) + 1;
      height = uint24(bytes, payload + 7) + 1;
    } else if (type === 'ANMF') {
      delaysMs.push(uint24(bytes, payload + 12));
    }

    offset = payload + size + (size % 2);
  }

  if (width === 0 || height === 0) {
    throw new Error('WebP: sem o chunk VP8X; não dá para ler o tamanho da animação.');
  }
  if (width > MAX_WEBP_SIDE || height > MAX_WEBP_SIDE) {
    throw new Error(`WebP: ${width} × ${height} passa do teto de ${MAX_WEBP_SIDE} px por lado.`);
  }

  return { width, height, delaysMs: delaysMs.length > 0 ? delaysMs : [0] };
}

/** O navegador decodifica imagem quadro a quadro (WebCodecs). */
export function supportsImageDecoder(): boolean {
  return typeof globalThis.ImageDecoder === 'function';
}

/**
 * Fonte de quadros para o canvas do GifPlayback. O quadro 0 já vem decodificado, e o primeiro
 * `draw(ctx, 0)` o pinta na hora: o canvas troca de lugar com o poster sem ficar vazio. Os outros
 * `draw` pedem o quadro ao decodificador, com no máximo um pedido em voo (#390): os `draw` que
 * chegam durante um decode só guardam o último índice, que é decodificado quando o pendente
 * resolve. Assim um aparelho lento não acumula pedidos, e um quadro que já não é o pedido é
 * descartado sem pintar.
 *
 * No Firefox, o decodificador que volta a um quadro já decodificado (a volta do loop, do último
 * ao 0) entrega quadros "quebrados", de 0 × 0, que o `drawImage` recusa, e a animação sumia
 * depois da primeira volta (#545). O quadro sem tamanho não é pintado (o canvas fica no anterior)
 * e é decodificado de novo, uma vez, num decodificador novo do mesmo arquivo, que segue dali para
 * a frente. Outras falhas de pintar só vão para o log.
 */
export async function createWebpFrameSource(
  buffer: ArrayBuffer,
  delayToMs: (delay: number) => number
): Promise<FrameSource> {
  const info = parseAnimatedWebp(buffer);
  const openDecoder = () => new ImageDecoder({ data: buffer, type: 'image/webp' });
  let decoder = openDecoder();
  let firstFrame: VideoFrame | undefined;
  try {
    await decoder.tracks.ready;
    firstFrame = (await decoder.decode({ frameIndex: 0 })).image;
  } catch (error) {
    decoder.close();
    throw error;
  }

  let requested = -1;
  let decoding = false;
  let closed = false;
  let target: CanvasRenderingContext2D | undefined;

  /** O quadro quebrado do Firefox na volta do loop vem com 0 × 0. */
  const isBroken = (image: VideoFrame) => image.displayWidth === 0 || image.displayHeight === 0;

  const paint = (ctx: CanvasRenderingContext2D, image: VideoFrame) => {
    ctx.clearRect(0, 0, info.width, info.height);
    ctx.drawImage(image, 0, 0, info.width, info.height);
  };

  /**
   * Pinta o quadro decodificado, se ainda é o pedido. Devolve `true` quando o quadro veio
   * quebrado (0 × 0) na primeira tentativa e deve ser decodificado de novo num decodificador novo.
   * Testado antes de pintar: o canvas não é limpo e fica no quadro anterior, em vez de piscar
   * vazio.
   */
  const paintDecoded = (image: VideoFrame, frameIndex: number, retry: boolean): boolean => {
    if (closed || requested !== frameIndex || !target) {
      return false;
    }
    if (!isBroken(image)) {
      paint(target, image);
      return false;
    }
    if (retry) {
      console.error('[GifPlayback] quadro do WebP sem tamanho no decodificador novo.');
      return false;
    }
    return true;
  };

  /** Troca o decodificador por um novo do mesmo arquivo; se não abrir, para de decodificar. */
  const reopenDecoder = (): boolean => {
    try {
      decoder.close();
      // Usado sem esperar o `tracks.ready` de propósito: o `decode` espera o arquivo ser lido, e
      // o quadro 0 deste arquivo já decodificou uma vez.
      decoder = openDecoder();
      return true;
    } catch (error) {
      closed = true;
      console.error('[GifPlayback] falha ao reabrir o decodificador do WebP:', error);
      return false;
    }
  };

  /**
   * Decodifica o último índice pedido; ao terminar, segue para o próximo se o pedido mudou.
   * `retry`: este pedido já é a segunda tentativa, num decodificador novo.
   */
  const decodeRequested = (retry = false) => {
    const frameIndex = requested;
    let reopen = false;
    let decoded: Promise<ImageDecodeResult>;
    try {
      decoded = decoder.decode({ frameIndex });
    } catch (error) {
      // Erro síncrono (fora da especificação) segue o caminho da promise rejeitada: sem isso,
      // `decoding` ficaria `true` e a animação congelaria num quadro (#482).
      decoded = Promise.reject(error);
    }
    decoding = true;
    decoded
      .then(
        ({ image }) => {
          try {
            reopen = paintDecoded(image, frameIndex, retry);
          } catch (error) {
            console.error('[GifPlayback] falha ao pintar quadro do WebP no canvas:', error);
          } finally {
            image.close();
          }
        },
        (error: unknown) => {
          if (!closed) {
            console.error('[GifPlayback] falha ao decodificar quadro do WebP:', error);
          }
        }
      )
      .finally(() => {
        decoding = false;
        if (closed) {
          return;
        }
        if (reopen) {
          if (reopenDecoder()) {
            decodeRequested(true);
          }
        } else if (requested !== frameIndex) {
          decodeRequested();
        }
      });
  };

  return {
    width: info.width,
    height: info.height,
    delaysMs: info.delaysMs.map(delayToMs),
    draw(ctx, frameIndex) {
      if (closed) {
        return;
      }
      requested = frameIndex;
      target = ctx;
      if (firstFrame && frameIndex === 0) {
        const image = firstFrame;
        firstFrame = undefined;
        try {
          // Quadro 0 sem tamanho (0 × 0): não limpa nem pinta o canvas; o próximo quadro pinta.
          if (!isBroken(image)) {
            paint(ctx, image);
          }
        } finally {
          image.close();
        }
        return;
      }
      if (!decoding) {
        decodeRequested();
      }
    },
    dispose() {
      closed = true;
      firstFrame?.close();
      firstFrame = undefined;
      decoder.close();
    },
  };
}
