/**
 * Animação quadro a quadro num canvas, com play / pause que congela no quadro atual.
 *
 * Por padrão, o fetch e a decodificação só começam no primeiro play: parada, a instância mostra
 * só o `<img>` estático (poster / quadro 0).
 *
 * Dois formatos: WebP animado com alpha (#29), decodificado um quadro por vez pelo
 * `ImageDecoder`, fora da main thread (`animated-webp.ts`), que é o que a Home usa (retrato e
 * flor, #545); e GIF, decodificado inteiro pela gifuct-js na main thread. Sem `ImageDecoder` no
 * navegador, o WebP toca no próprio `<img>`: ao tocar, o `src` vira o arquivo animado; ao parar,
 * volta ao poster (quadro 0). O relógio acorda no fim de cada quadro (`setTimeout`), não a cada
 * vsync.
 */

import { decompressFrames, type ParsedFrame, parseGIF } from 'gifuct-js';
import { homePerfRecord, homePerfTimeAsync, isHomePerfEnabled } from '../../../lib/home-perf';
import { createWebpFrameSource, isWebp, isWebpUrl, supportsImageDecoder } from './animated-webp';

export const GIF_PLAYBACK_EVENTS = {
  play: 'gif-playback:play',
  pause: 'gif-playback:pause',
  set: 'gif-playback:set',
} as const;

export type GifPlaybackSetDetail = {
  playing: boolean;
};

/** Quadros prontos para pintar no canvas: GIF (gifuct-js) ou WebP animado (`ImageDecoder`). */
export type FrameSource = {
  width: number;
  height: number;
  delaysMs: readonly number[];
  draw: (ctx: CanvasRenderingContext2D, frameIndex: number) => void;
  dispose: () => void;
};

export type GifPlaybackController = {
  setPlaying: (playing: boolean) => void;
  getPlaying: () => boolean;
  getFrameIndex: () => number;
  dispose: () => void;
};

/**
 * Duração do quadro em ms (a `delay` da gifuct-js e a duração do `ANMF` do WebP já vêm em ms).
 * Até 10 ms vale 100 ms, a regra dos navegadores para GIF: um arquivo com tempo 0 ou 1 não
 * acorda o relógio a cada milissegundo.
 */
export function gifDelayToMs(delay: number): number {
  return delay > 10 ? delay : 100;
}

/**
 * Frame-index scheduler — pausing does not reset index or accumulated time
 * for the current frame slot.
 */
export class GifFrameScheduler {
  private frameIndex = 0;
  private playing = false;
  private accumulatedMs = 0;

  constructor(private readonly frameDelaysMs: readonly number[]) {}

  setPlaying(playing: boolean): void {
    this.playing = playing;
  }

  getPlaying(): boolean {
    return this.playing;
  }

  getFrameIndex(): number {
    return this.frameIndex;
  }

  /**
   * Tempo até o quadro atual acabar, para agendar o próximo avanço (#545). `Infinity` parado ou
   * com um quadro só: não há o que agendar.
   */
  msUntilNextFrame(): number {
    if (!this.playing || this.frameDelaysMs.length <= 1) {
      return Number.POSITIVE_INFINITY;
    }
    const delay = this.frameDelaysMs[this.frameIndex] ?? 100;
    return Math.max(0, delay - this.accumulatedMs);
  }

  /** Advance playback clock. Returns true when the visible frame index changed. */
  tick(deltaMs: number): boolean {
    if (!this.playing || this.frameDelaysMs.length <= 1) {
      return false;
    }

    this.accumulatedMs += deltaMs;
    let advanced = false;

    while (this.frameDelaysMs.length > 1) {
      const delay = this.frameDelaysMs[this.frameIndex] ?? 100;
      if (this.accumulatedMs < delay) {
        break;
      }
      this.accumulatedMs -= delay;
      this.frameIndex = (this.frameIndex + 1) % this.frameDelaysMs.length;
      advanced = true;
    }

    return advanced;
  }
}

type CompositingState = {
  previousFrameIndex: number | null;
  savedImageData: ImageData | null;
};

function createCompositingState(): CompositingState {
  return { previousFrameIndex: null, savedImageData: null };
}

/** Draw one GIF frame with disposal handling (for full redraws). */
export function drawGifFrame(
  ctx: CanvasRenderingContext2D,
  frames: ParsedFrame[],
  frameIndex: number,
  width: number,
  height: number,
  state: CompositingState
): void {
  const frame = frames[frameIndex];
  if (!frame) {
    return;
  }

  if (state.previousFrameIndex !== null) {
    const previous = frames[state.previousFrameIndex];
    if (previous?.disposalType === 2) {
      ctx.clearRect(
        previous.dims.left,
        previous.dims.top,
        previous.dims.width,
        previous.dims.height
      );
    } else if (previous?.disposalType === 3 && state.savedImageData) {
      ctx.putImageData(state.savedImageData, 0, 0);
    }
  }

  if (frame.disposalType === 3) {
    state.savedImageData = ctx.getImageData(0, 0, width, height);
  }

  const patch = frame.patch;
  const imageData = new ImageData(
    new Uint8ClampedArray(patch),
    frame.dims.width,
    frame.dims.height
  );
  ctx.putImageData(imageData, frame.dims.left, frame.dims.top);
  state.previousFrameIndex = frameIndex;
}

/**
 * Compõe os quadros 0…alvo, para o canvas ficar igual a uma pausa no meio da animação. Devolve o
 * estado de composição, para o quadro seguinte ser desenhado por cima (`createGifCompositor`).
 */
export function compositeGifThroughFrame(
  ctx: CanvasRenderingContext2D,
  frames: ParsedFrame[],
  targetIndex: number,
  width: number,
  height: number
): CompositingState {
  ctx.clearRect(0, 0, width, height);
  const state = createCompositingState();
  for (let i = 0; i <= targetIndex; i += 1) {
    drawGifFrame(ctx, frames, i, width, height, state);
  }
  return state;
}

/**
 * Pinta o quadro pedido reaproveitando o que já está no canvas (#397). No avanço de um quadro
 * (o caso do loop), desenha só o seguinte, com o descarte do anterior; o mesmo quadro de novo
 * não repinta; qualquer outro salto (a volta ao 0, para trás, quadro pulado) recompõe do zero.
 * Supõe que só ele desenha neste canvas. Se o navegador perder o contexto 2D (pressão de
 * memória), os quadros saem incompletos até o loop voltar ao 0, que recompõe do zero.
 */
export function createGifCompositor(
  frames: ParsedFrame[],
  width: number,
  height: number
): (ctx: CanvasRenderingContext2D, targetIndex: number) => void {
  let state: CompositingState | null = null;

  return (ctx, targetIndex) => {
    const drawnIndex = state?.previousFrameIndex ?? null;
    if (state && drawnIndex === targetIndex) {
      return;
    }
    if (state && drawnIndex !== null && targetIndex === drawnIndex + 1) {
      drawGifFrame(ctx, frames, targetIndex, width, height, state);
      return;
    }
    state = compositeGifThroughFrame(ctx, frames, targetIndex, width, height);
  };
}

function parsePlayingDataset(value: string | undefined): boolean | undefined {
  if (value === 'true') {
    return true;
  }
  if (value === 'false') {
    return false;
  }
  return undefined;
}

function dispatchPlaybackEvent(
  el: HTMLElement,
  type: (typeof GIF_PLAYBACK_EVENTS)[keyof typeof GIF_PLAYBACK_EVENTS],
  playing: boolean
) {
  el.dispatchEvent(
    new CustomEvent<GifPlaybackSetDetail>(type, {
      bubbles: true,
      detail: { playing },
    })
  );
}

/** Animated GIF URL: `data-gif-src` on wrapper or img, else the img src. */
export function resolveGifSrc(el: HTMLElement, img: HTMLImageElement): string {
  const fromWrapper = el.dataset.gifSrc?.trim();
  if (fromWrapper) {
    return fromWrapper;
  }
  const fromImg = img.dataset.gifSrc?.trim();
  if (fromImg) {
    return fromImg;
  }
  return img.currentSrc || img.src;
}

function createGifFrameSource(buffer: ArrayBuffer): FrameSource {
  const parsed = parseGIF(buffer);
  const frames = decompressFrames(parsed, true);
  const width = parsed.lsd.width;
  const height = parsed.lsd.height;
  return {
    width,
    height,
    delaysMs: frames.map((frame) => gifDelayToMs(frame.delay)),
    draw: createGifCompositor(frames, width, height),
    dispose: () => {},
  };
}

async function decodeFrameSource(buffer: ArrayBuffer): Promise<FrameSource> {
  if (isWebp(new Uint8Array(buffer, 0, Math.min(buffer.byteLength, 12)))) {
    return createWebpFrameSource(buffer, gifDelayToMs);
  }
  return createGifFrameSource(buffer);
}

async function loadFrameSource(src: string): Promise<FrameSource> {
  const label = src.split('/').pop() || src;

  const run = async () => {
    const fetchStart = performance.now();
    const response = await fetch(src);
    if (!response.ok) {
      throw new Error(`GifPlayback: failed to fetch ${src} (${response.status})`);
    }

    const buffer = await response.arrayBuffer();
    const fetchMs = performance.now() - fetchStart;

    const decodeStart = performance.now();
    const source = await decodeFrameSource(buffer);
    const decodeMs = performance.now() - decodeStart;

    if (isHomePerfEnabled()) {
      homePerfRecord(`gif:fetch:${label}`, fetchMs, {
        bytes: buffer.byteLength,
        src: label,
      });
      homePerfRecord(`gif:decode:${label}`, decodeMs, {
        frames: source.delaysMs.length,
        w: source.width,
        h: source.height,
        bytes: buffer.byteLength,
      });
    }

    return source;
  };

  return homePerfTimeAsync(`gif:total:${label}`, run, { src: label });
}

/**
 * WebP animado sem `ImageDecoder`: o próprio `<img>` toca o arquivo. Tocar troca o `src` pelo
 * animado; parar volta ao poster (o quadro 0, com o mesmo recorte). O `srcset` e o `sizes` do
 * poster (#390) saem enquanto toca, porque o navegador prefere o `srcset` ao `src`, e voltam ao
 * parar.
 */
function createNativeToggle(img: HTMLImageElement, animatedSrc: string) {
  const posterSrc = img.getAttribute('src') ?? animatedSrc;
  const posterSrcset = img.getAttribute('srcset');
  const posterSizes = img.getAttribute('sizes');
  return (playing: boolean) => {
    if (playing) {
      img.removeAttribute('srcset');
      img.removeAttribute('sizes');
      img.setAttribute('src', animatedSrc);
      return;
    }
    if (posterSizes !== null) {
      img.setAttribute('sizes', posterSizes);
    }
    if (posterSrcset !== null) {
      img.setAttribute('srcset', posterSrcset);
    }
    img.setAttribute('src', posterSrc);
  };
}

export type BindGifPlaybackOptions = {
  playing?: boolean;
  /**
   * When true (default if initially paused), defer fetch/decode until the
   * first play. Static `<img>` (poster / frame 0) stays visible until then.
   */
  lazy?: boolean;
};

/**
 * Decode the slotted `<img>` GIF into a canvas and control frame playback.
 * Returns a controller with `setPlaying` for runtime toggles.
 */
export function bindGifPlayback(
  el: HTMLElement,
  options: BindGifPlaybackOptions = {}
): GifPlaybackController {
  const img = el.querySelector('img');
  if (!(img instanceof HTMLImageElement)) {
    throw new Error('GifPlayback: wrapper must contain an <img> slot child.');
  }

  const src = resolveGifSrc(el, img);
  if (!src) {
    throw new Error('GifPlayback: <img> is missing src.');
  }

  let playing = options.playing ?? parsePlayingDataset(el.dataset.gifPlaying) ?? false;
  const lazy = options.lazy ?? !playing;
  let disposed = false;
  let timerId: ReturnType<typeof setTimeout> | undefined;
  let lastTick = 0;
  let scheduler: GifFrameScheduler | undefined;
  let source: FrameSource | undefined;
  let canvas: HTMLCanvasElement | undefined;
  let ctx: CanvasRenderingContext2D | null = null;
  let decodePromise: Promise<void> | null = null;
  let decoded = false;
  let nativeWebp =
    isWebpUrl(src) && !supportsImageDecoder() ? createNativeToggle(img, src) : undefined;

  const setDatasetPlaying = (value: boolean) => {
    el.dataset.gifPlaying = String(value);
  };

  const paintFrame = (frameIndex: number) => {
    if (!ctx || !source) {
      return;
    }
    source.draw(ctx, frameIndex);
  };

  const stopLoop = () => {
    if (timerId !== undefined) {
      clearTimeout(timerId);
      timerId = undefined;
    }
  };

  /**
   * O relógio acorda só quando o quadro atual acaba (#545), não a cada quadro da tela: um
   * `requestAnimationFrame` contínuo fazia o navegador produzir um quadro da página inteira a
   * cada vsync (60 por segundo) para uma animação de 5 a 10 quadros por segundo.
   */
  const scheduleNextFrame = () => {
    const wait = scheduler?.msUntilNextFrame() ?? Number.POSITIVE_INFINITY;
    if (Number.isFinite(wait)) {
      timerId = setTimeout(loop, wait);
    }
  };

  const loop = () => {
    timerId = undefined;
    if (disposed || !playing || !scheduler || !ctx) {
      return;
    }

    const now = performance.now();
    if (scheduler.tick(now - lastTick)) {
      paintFrame(scheduler.getFrameIndex());
    }
    lastTick = now;
    scheduleNextFrame();
  };

  /**
   * Guarda o tempo já corrido no quadro atual antes de parar: o relógio só soma quando o timer
   * dispara, e sem isto cada retomada recomeçaria o quadro do zero. No retrato, que até a #845
   * tocava em sessões curtas de scroll (idle em 150 ms, quadros de 200 ms), ele quase não andava;
   * hoje a pausa vem da aba oculta.
   */
  const savePlayedTime = () => {
    if (timerId === undefined || !scheduler) {
      return;
    }
    const now = performance.now();
    if (scheduler.tick(now - lastTick)) {
      paintFrame(scheduler.getFrameIndex());
    }
    lastTick = now;
  };

  /** Liga ou para o relógio; ao parar, guarda antes o tempo já corrido no quadro. */
  const setClockPlaying = (next: boolean) => {
    if (!next) {
      savePlayedTime();
    }
    scheduler?.setPlaying(next);
  };

  const startLoop = () => {
    stopLoop();
    if (playing && scheduler) {
      lastTick = performance.now();
      scheduleNextFrame();
    }
  };

  const mountCanvas = (frameSource: FrameSource) => {
    source = frameSource;
    canvas = document.createElement('canvas');
    canvas.className = 'gif-playback__canvas';
    canvas.width = frameSource.width;
    canvas.height = frameSource.height;
    canvas.setAttribute('aria-hidden', 'true');
    ctx = canvas.getContext('2d');

    if (!ctx) {
      throw new Error('GifPlayback: 2D canvas context unavailable.');
    }

    img.insertAdjacentElement('afterend', canvas);
    img.classList.add('gif-playback__source--ready');

    scheduler = new GifFrameScheduler(frameSource.delaysMs);
    scheduler.setPlaying(playing);

    paintFrame(0);
    startLoop();
    decoded = true;
  };

  const ensureDecoded = (): Promise<void> => {
    if (decoded || nativeWebp) {
      return Promise.resolve();
    }
    if (decodePromise) {
      return decodePromise;
    }

    decodePromise = loadFrameSource(src)
      .then((frameSource) => {
        if (disposed) {
          frameSource.dispose();
          return;
        }
        mountCanvas(frameSource);
      })
      .catch((error: unknown) => {
        console.error('[GifPlayback] decode failed — keeping native <img>:', error);
        decodePromise = null;
        // `ImageDecoder` que não decodifica o WebP: o próprio `<img>` toca o arquivo (#29).
        if (!disposed && isWebpUrl(src)) {
          nativeWebp = createNativeToggle(img, src);
          nativeWebp(playing);
        }
      });

    return decodePromise;
  };

  const applyPlaying = (next: boolean, emit = true) => {
    if (playing === next) {
      if (next && !decoded) {
        void ensureDecoded();
      }
      return;
    }

    playing = next;
    setClockPlaying(next);
    setDatasetPlaying(next);
    nativeWebp?.(next);

    if (next) {
      void ensureDecoded().then(() => {
        if (disposed || !playing) {
          return;
        }
        scheduler?.setPlaying(true);
        startLoop();
      });
      if (emit) {
        dispatchPlaybackEvent(el, GIF_PLAYBACK_EVENTS.play, true);
      }
    } else {
      stopLoop();
      if (emit) {
        dispatchPlaybackEvent(el, GIF_PLAYBACK_EVENTS.pause, false);
      }
    }
  };

  const onSetEvent = (event: Event) => {
    const detail = (event as CustomEvent<GifPlaybackSetDetail>).detail;
    if (detail && typeof detail.playing === 'boolean') {
      applyPlaying(detail.playing);
    }
  };

  const onPlayEvent = () => applyPlaying(true);
  const onPauseEvent = () => applyPlaying(false);

  el.addEventListener(GIF_PLAYBACK_EVENTS.set, onSetEvent);
  el.addEventListener(GIF_PLAYBACK_EVENTS.play, onPlayEvent);
  el.addEventListener(GIF_PLAYBACK_EVENTS.pause, onPauseEvent);

  const observer = new MutationObserver((records) => {
    for (const record of records) {
      if (record.type !== 'attributes' || record.attributeName !== 'data-gif-playing') {
        continue;
      }
      const parsed = parsePlayingDataset(el.dataset.gifPlaying);
      if (parsed !== undefined) {
        applyPlaying(parsed, false);
      }
    }
  });

  observer.observe(el, {
    attributes: true,
    attributeFilter: ['data-gif-playing'],
  });

  setDatasetPlaying(playing);

  if (!lazy || playing) {
    void ensureDecoded();
  }
  if (playing) {
    nativeWebp?.(true);
  }

  return {
    setPlaying: (next: boolean) => {
      applyPlaying(next);
      dispatchPlaybackEvent(el, GIF_PLAYBACK_EVENTS.set, next);
    },
    getPlaying: () => playing,
    getFrameIndex: () => scheduler?.getFrameIndex() ?? 0,
    dispose: () => {
      if (disposed) {
        return;
      }
      disposed = true;
      stopLoop();
      observer.disconnect();
      el.removeEventListener(GIF_PLAYBACK_EVENTS.set, onSetEvent);
      el.removeEventListener(GIF_PLAYBACK_EVENTS.play, onPlayEvent);
      el.removeEventListener(GIF_PLAYBACK_EVENTS.pause, onPauseEvent);
      canvas?.remove();
      source?.dispose();
      nativeWebp?.(false);
      img.classList.remove('gif-playback__source--ready');
    },
  };
}

const disposeByRoot = new WeakMap<HTMLElement, GifPlaybackController>();

/**
 * Auto-bind every `[data-gif-playback]` under `root` (Astro wrapper islands).
 */
export function initGifPlaybacks(root: ParentNode = document): void {
  const nodes = root.querySelectorAll<HTMLElement>(
    '[data-gif-playback]:not([data-gif-playback-bound])'
  );

  for (const el of nodes) {
    if (disposeByRoot.has(el)) {
      continue;
    }

    const initialPlaying = parsePlayingDataset(el.dataset.gifPlaying) ?? false;
    const controller = bindGifPlayback(el, { playing: initialPlaying });

    el.dataset.gifPlaybackBound = 'true';
    disposeByRoot.set(el, controller);

    const cleanup = () => {
      controller.dispose();
      disposeByRoot.delete(el);
      el.removeAttribute('data-gif-playback-bound');
      document.removeEventListener('astro:before-swap', cleanup);
    };

    document.addEventListener('astro:before-swap', cleanup);
  }
}
