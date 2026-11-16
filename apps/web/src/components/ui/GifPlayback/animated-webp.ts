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
 */
export async function createWebpFrameSource(
  buffer: ArrayBuffer,
  delayToMs: (delay: number) => number
): Promise<FrameSource> {
  const info = parseAnimatedWebp(buffer);
  const decoder = new ImageDecoder({ data: buffer, type: 'image/webp' });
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

  const paint = (ctx: CanvasRenderingContext2D, image: VideoFrame) => {
    ctx.clearRect(0, 0, info.width, info.height);
    ctx.drawImage(image, 0, 0, info.width, info.height);
  };

  /** Decodifica o último índice pedido; ao terminar, segue para o próximo se o pedido mudou. */
  const decodeRequested = () => {
    const frameIndex = requested;
    decoding = true;
    decoder
      .decode({ frameIndex })
      .then(
        ({ image }) => {
          try {
            if (!closed && requested === frameIndex && target) {
              paint(target, image);
            }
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
        if (!closed && requested !== frameIndex) {
          decodeRequested();
        }
      });
  };

  return {
    width: info.width,
    height: info.height,
    delaysMs: info.delaysMs.map(delayToMs),
    draw(ctx, frameIndex) {
      requested = frameIndex;
      target = ctx;
      if (firstFrame && frameIndex === 0) {
        const image = firstFrame;
        firstFrame = undefined;
        try {
          paint(ctx, image);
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
