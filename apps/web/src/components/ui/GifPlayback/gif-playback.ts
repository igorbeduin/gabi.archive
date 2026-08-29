/**
 * Canvas-based GIF playback with play / pause that freezes on the current frame.
 *
 * By default, fetch + gifuct-js decode are deferred until the first play request
 * so paused instances keep a lightweight static `<img>` (poster / frame 0) only.
 */

import { decompressFrames, type ParsedFrame, parseGIF } from 'gifuct-js';
import { homePerfRecord, homePerfTimeAsync, isHomePerfEnabled } from '../../../lib/home-perf';

export const GIF_PLAYBACK_EVENTS = {
  play: 'gif-playback:play',
  pause: 'gif-playback:pause',
  set: 'gif-playback:set',
} as const;

export type GifPlaybackSetDetail = {
  playing: boolean;
};

export type GifPlaybackController = {
  setPlaying: (playing: boolean) => void;
  getPlaying: () => boolean;
  getFrameIndex: () => number;
  dispose: () => void;
};

/** gifuct-js `delay` is already milliseconds (GIF centiseconds × 10). */
export function gifDelayToMs(delay: number): number {
  return delay > 0 ? delay : 100;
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

/** Composite frames 0…target so the canvas matches a mid-animation freeze. */
export function compositeGifThroughFrame(
  ctx: CanvasRenderingContext2D,
  frames: ParsedFrame[],
  targetIndex: number,
  width: number,
  height: number
): void {
  ctx.clearRect(0, 0, width, height);
  const state = createCompositingState();
  for (let i = 0; i <= targetIndex; i += 1) {
    drawGifFrame(ctx, frames, i, width, height, state);
  }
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

async function loadGifFrames(
  src: string
): Promise<{ frames: ParsedFrame[]; width: number; height: number }> {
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
    const parsed = parseGIF(buffer);
    const frames = decompressFrames(parsed, true);
    const decodeMs = performance.now() - decodeStart;

    if (isHomePerfEnabled()) {
      homePerfRecord(`gif:fetch:${label}`, fetchMs, {
        bytes: buffer.byteLength,
        src: label,
      });
      homePerfRecord(`gif:decode:${label}`, decodeMs, {
        frames: frames.length,
        w: parsed.lsd.width,
        h: parsed.lsd.height,
        bytes: buffer.byteLength,
      });
    }

    return {
      frames,
      width: parsed.lsd.width,
      height: parsed.lsd.height,
    };
  };

  return homePerfTimeAsync(`gif:total:${label}`, run, { src: label });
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
  let rafId: number | undefined;
  let lastTimestamp = 0;
  let scheduler: GifFrameScheduler | undefined;
  let frames: ParsedFrame[] = [];
  let canvas: HTMLCanvasElement | undefined;
  let ctx: CanvasRenderingContext2D | null = null;
  let decodePromise: Promise<void> | null = null;
  let decoded = false;

  const setDatasetPlaying = (value: boolean) => {
    el.dataset.gifPlaying = String(value);
  };

  const paintFrame = (frameIndex: number) => {
    if (!ctx || !canvas || frames.length === 0) {
      return;
    }
    compositeGifThroughFrame(ctx, frames, frameIndex, canvas.width, canvas.height);
  };

  const stopLoop = () => {
    if (rafId !== undefined) {
      cancelAnimationFrame(rafId);
      rafId = undefined;
    }
    lastTimestamp = 0;
  };

  const loop = (timestamp: number) => {
    if (disposed || !playing || !scheduler || !ctx) {
      return;
    }

    if (lastTimestamp === 0) {
      lastTimestamp = timestamp;
    }

    const delta = timestamp - lastTimestamp;
    lastTimestamp = timestamp;

    if (scheduler.tick(delta)) {
      paintFrame(scheduler.getFrameIndex());
    }

    rafId = requestAnimationFrame(loop);
  };

  const startLoop = () => {
    stopLoop();
    if (playing && scheduler) {
      rafId = requestAnimationFrame(loop);
    }
  };

  const mountCanvas = (decodedFrames: ParsedFrame[], width: number, height: number) => {
    frames = decodedFrames;
    canvas = document.createElement('canvas');
    canvas.className = 'gif-playback__canvas';
    canvas.width = width;
    canvas.height = height;
    canvas.setAttribute('aria-hidden', 'true');
    ctx = canvas.getContext('2d');

    if (!ctx) {
      throw new Error('GifPlayback: 2D canvas context unavailable.');
    }

    img.insertAdjacentElement('afterend', canvas);
    img.classList.add('gif-playback__source--ready');

    const delays = frames.map((frame) => gifDelayToMs(frame.delay));
    scheduler = new GifFrameScheduler(delays);
    scheduler.setPlaying(playing);

    paintFrame(0);
    startLoop();
    decoded = true;
  };

  const ensureDecoded = (): Promise<void> => {
    if (decoded) {
      return Promise.resolve();
    }
    if (decodePromise) {
      return decodePromise;
    }

    decodePromise = loadGifFrames(src)
      .then(({ frames: decodedFrames, width, height }) => {
        if (disposed) {
          return;
        }
        mountCanvas(decodedFrames, width, height);
      })
      .catch((error: unknown) => {
        console.error('[GifPlayback] decode failed — keeping native <img>:', error);
        decodePromise = null;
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
    scheduler?.setPlaying(next);
    setDatasetPlaying(next);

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
