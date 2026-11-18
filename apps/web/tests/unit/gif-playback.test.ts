import type { ParsedFrame } from 'gifuct-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  bindGifPlayback,
  compositeGifThroughFrame,
  createGifCompositor,
  GIF_PLAYBACK_EVENTS,
  GifFrameScheduler,
  gifDelayToMs,
  resolveGifSrc,
} from '../../src/components/ui/GifPlayback/gif-playback';

describe('GifFrameScheduler', () => {
  it('preserves frame index while paused (does not reset on pause)', () => {
    const delays = [100, 100, 100];
    const scheduler = new GifFrameScheduler(delays);

    scheduler.setPlaying(true);
    scheduler.tick(150);
    expect(scheduler.getFrameIndex()).toBe(1);

    scheduler.setPlaying(false);
    scheduler.tick(5000);
    expect(scheduler.getFrameIndex()).toBe(1);

    scheduler.setPlaying(true);
    scheduler.tick(100);
    expect(scheduler.getFrameIndex()).toBe(2);
  });

  it('does not advance frames when paused from the start', () => {
    const scheduler = new GifFrameScheduler([50, 50, 50]);
    scheduler.setPlaying(false);
    scheduler.tick(1000);
    expect(scheduler.getFrameIndex()).toBe(0);
  });

  it('diz quanto falta para o quadro atual acabar, para o relógio dormir até lá (#545)', () => {
    const scheduler = new GifFrameScheduler([100, 200, 100]);
    expect(scheduler.msUntilNextFrame()).toBe(Number.POSITIVE_INFINITY);

    scheduler.setPlaying(true);
    expect(scheduler.msUntilNextFrame()).toBe(100);
    scheduler.tick(40);
    expect(scheduler.msUntilNextFrame()).toBe(60);
    scheduler.tick(70);
    expect(scheduler.getFrameIndex()).toBe(1);
    expect(scheduler.msUntilNextFrame()).toBe(190);

    scheduler.setPlaying(false);
    expect(scheduler.msUntilNextFrame()).toBe(Number.POSITIVE_INFINITY);
    expect(new GifFrameScheduler([100]).msUntilNextFrame()).toBe(Number.POSITIVE_INFINITY);
  });
});

/**
 * Canvas 2D de mentira, com um buffer RGBA de verdade: basta para `putImageData`, `getImageData`
 * e `clearRect`, e conta os `putImageData` (#397).
 */
function createFakeCanvas(width: number, height: number) {
  const pixels = new Uint8ClampedArray(width * height * 4);
  let puts = 0;
  const forEachPixel = (
    left: number,
    top: number,
    w: number,
    h: number,
    fn: (canvasOffset: number, patchOffset: number) => void
  ) => {
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const cx = left + x;
        const cy = top + y;
        if (cx >= 0 && cy >= 0 && cx < width && cy < height) {
          fn((cy * width + cx) * 4, (y * w + x) * 4);
        }
      }
    }
  };
  const ctx = {
    clearRect: (left: number, top: number, w: number, h: number) =>
      forEachPixel(left, top, w, h, (offset) => pixels.fill(0, offset, offset + 4)),
    getImageData: (left: number, top: number, w: number, h: number) => {
      const data = new Uint8ClampedArray(w * h * 4);
      forEachPixel(left, top, w, h, (offset, patchOffset) =>
        data.set(pixels.subarray(offset, offset + 4), patchOffset)
      );
      return { data, width: w, height: h };
    },
    putImageData: (
      image: { data: Uint8ClampedArray; width: number; height: number },
      left: number,
      top: number
    ) => {
      puts += 1;
      forEachPixel(left, top, image.width, image.height, (offset, patchOffset) =>
        pixels.set(image.data.subarray(patchOffset, patchOffset + 4), offset)
      );
    },
  };
  return {
    ctx: ctx as unknown as CanvasRenderingContext2D,
    snapshot: () => Array.from(pixels),
    puts: () => puts,
  };
}

/** Quadro de 2×2 numa tela 4×4, de uma cor só, com o descarte pedido. */
function solidFrame(left: number, top: number, value: number, disposalType: number): ParsedFrame {
  return {
    dims: { left, top, width: 2, height: 2 },
    patch: new Uint8ClampedArray(16).fill(value),
    disposalType,
    delay: 100,
  } as unknown as ParsedFrame;
}

describe('createGifCompositor (#397)', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'ImageData',
      class {
        constructor(
          readonly data: Uint8ClampedArray,
          readonly width: number,
          readonly height: number
        ) {}
      }
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  // Os quatro tipos de descarte, para o incremental cobrir clear (2) e restore (3).
  const frames = [
    solidFrame(0, 0, 10, 1),
    solidFrame(1, 1, 20, 2),
    solidFrame(2, 2, 30, 3),
    solidFrame(0, 2, 40, 0),
    solidFrame(2, 0, 50, 1),
  ];

  it('no avanço de um quadro desenha só o quadro seguinte, sem recompor desde o 0', () => {
    const canvas = createFakeCanvas(4, 4);
    const draw = createGifCompositor(frames, 4, 4);

    draw(canvas.ctx, 0);
    expect(canvas.puts()).toBe(1);

    for (let index = 1; index < frames.length; index += 1) {
      const before = canvas.puts();
      draw(canvas.ctx, index);
      // Um quadro desenhado (+1 do restore do descarte 3 no quadro depois do 2).
      expect(canvas.puts() - before).toBe(index === 3 ? 2 : 1);
    }
  });

  it('o mesmo quadro de novo não repinta', () => {
    const canvas = createFakeCanvas(4, 4);
    const draw = createGifCompositor(frames, 4, 4);
    draw(canvas.ctx, 2);
    const before = canvas.puts();
    draw(canvas.ctx, 2);
    expect(canvas.puts()).toBe(before);
  });

  it('pinta os mesmos pixels que a recomposição do zero, no loop e nos saltos', () => {
    const canvas = createFakeCanvas(4, 4);
    const reference = createFakeCanvas(4, 4);
    const draw = createGifCompositor(frames, 4, 4);

    // Duas voltas do loop, um salto para trás e um quadro pulado.
    for (const index of [0, 1, 2, 3, 4, 0, 1, 2, 3, 4, 1, 3, 4]) {
      draw(canvas.ctx, index);
      compositeGifThroughFrame(reference.ctx, frames, index, 4, 4);
      expect(canvas.snapshot(), `quadro ${index}`).toEqual(reference.snapshot());
    }
  });
});

describe('gifDelayToMs', () => {
  it('uses gifuct-js delay as ms with a minimum fallback', () => {
    expect(gifDelayToMs(50)).toBe(50);
    expect(gifDelayToMs(100)).toBe(100);
    expect(gifDelayToMs(0)).toBe(100);
  });

  it('até 10 ms vale 100 ms, como os navegadores fazem com GIF (#545)', () => {
    expect(gifDelayToMs(1)).toBe(100);
    expect(gifDelayToMs(10)).toBe(100);
    expect(gifDelayToMs(11)).toBe(11);
    expect(gifDelayToMs(-5)).toBe(100);
  });
});

describe('resolveGifSrc', () => {
  it('prefers data-gif-src on the wrapper, then the img', () => {
    const host = document.createElement('div');
    const img = document.createElement('img');
    img.src = '/images/poster.webp';
    host.appendChild(img);

    expect(resolveGifSrc(host, img)).toContain('/images/poster.webp');

    img.dataset.gifSrc = '/images/anim.gif';
    expect(resolveGifSrc(host, img)).toBe('/images/anim.gif');

    host.dataset.gifSrc = '/images/from-wrapper.gif';
    expect(resolveGifSrc(host, img)).toBe('/images/from-wrapper.gif');
  });
});

describe('bindGifPlayback', () => {
  let host: HTMLElement;

  beforeEach(() => {
    host = document.createElement('div');
    host.dataset.gifPlayback = 'true';
    document.body.appendChild(host);
  });

  afterEach(() => {
    host.remove();
    vi.restoreAllMocks();
  });

  it('throws when the wrapper has no img child', () => {
    expect(() => bindGifPlayback(host)).toThrow(/must contain an <img>/);
  });

  it('does not fetch while paused with lazy decode', () => {
    const img = document.createElement('img');
    img.src = '/images/poster.webp';
    img.dataset.gifSrc = '/images/anim.gif';
    host.appendChild(img);

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      arrayBuffer: async () => new ArrayBuffer(0),
    } as Response);

    const controller = bindGifPlayback(host, { playing: false, lazy: true });
    expect(fetchSpy).not.toHaveBeenCalled();
    controller.dispose();
  });

  it('fetches on first play when lazy', async () => {
    const img = document.createElement('img');
    img.src = '/images/poster.webp';
    img.dataset.gifSrc = '/images/anim.gif';
    host.appendChild(img);

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      arrayBuffer: async () => new ArrayBuffer(0),
    } as Response);

    const controller = bindGifPlayback(host, { playing: false, lazy: true });
    expect(fetchSpy).not.toHaveBeenCalled();

    host.dataset.gifPlaying = 'true';
    await vi.waitFor(() => {
      expect(controller.getPlaying()).toBe(true);
      expect(fetchSpy).toHaveBeenCalled();
    });

    const requested = String(fetchSpy.mock.calls[0]?.[0] ?? '');
    expect(requested).toContain('/images/anim.gif');

    controller.dispose();
  });

  it('reacts to data-gif-playing attribute changes via MutationObserver', async () => {
    const img = document.createElement('img');
    img.src = '/images/test.gif';
    host.appendChild(img);

    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      arrayBuffer: async () => new ArrayBuffer(0),
    } as Response);

    const controller = bindGifPlayback(host, { playing: false });
    host.dataset.gifPlaying = 'true';

    await vi.waitFor(() => {
      expect(controller.getPlaying()).toBe(true);
    });

    host.dataset.gifPlaying = 'false';
    await vi.waitFor(() => {
      expect(controller.getPlaying()).toBe(false);
    });

    controller.dispose();
  });

  it('handles gif-playback:set custom events', () => {
    const img = document.createElement('img');
    img.src = '/images/test.gif';
    host.appendChild(img);

    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('skip decode in test'));

    const controller = bindGifPlayback(host, { playing: false });

    host.dispatchEvent(new CustomEvent(GIF_PLAYBACK_EVENTS.set, { detail: { playing: true } }));
    expect(controller.getPlaying()).toBe(true);

    host.dispatchEvent(new CustomEvent(GIF_PLAYBACK_EVENTS.set, { detail: { playing: false } }));
    expect(controller.getPlaying()).toBe(false);

    controller.dispose();
  });
});
