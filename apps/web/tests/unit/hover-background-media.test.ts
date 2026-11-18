import { describe, expect, it, vi } from 'vitest';
import {
  type DecodableImage,
  dispatchHoverBackgroundGone,
  HOVER_BG_FADE_IN,
  HOVER_BG_FADE_OUT,
  hoverCorsFallbackSrc,
  hoverSrcCandidates,
  matchesHoverImageSrc,
  rememberHoverCorsFallback,
  resetHoverCorsFallback,
  resolveHoverPlay,
  shouldAbortFailedLoad,
  waitUntilDecoded,
} from '../../src/lib/hover-background-media';
import { HOVER_DEBOUNCE_MS } from '../../src/lib/video-hover';

function stubImage(overrides: Partial<DecodableImage> = {}): DecodableImage {
  const listeners = new Map<string, Set<EventListener>>();
  const img: DecodableImage = {
    complete: false,
    naturalWidth: 0,
    addEventListener(type: string, listener: EventListener) {
      const set = listeners.get(type) ?? new Set();
      set.add(listener);
      listeners.set(type, set);
    },
    removeEventListener(type: string, listener: EventListener) {
      listeners.get(type)?.delete(listener);
    },
    ...overrides,
  };
  return Object.assign(img, {
    emit(type: string) {
      for (const listener of listeners.get(type) ?? []) {
        listener(new Event(type));
      }
    },
  });
}

describe('waitUntilDecoded', () => {
  it('waits for decode() and does not resolve before it settles', async () => {
    let finish!: () => void;
    const decode = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        })
    );
    const pending = waitUntilDecoded(stubImage({ decode, naturalWidth: 16 }));
    const probe = vi.fn();
    void pending.then(probe);

    await Promise.resolve();
    expect(probe).not.toHaveBeenCalled();

    finish();
    await pending;
    expect(probe).toHaveBeenCalledOnce();
  });

  it('rejects when decode() fails', async () => {
    await expect(
      waitUntilDecoded(
        stubImage({
          decode: () => Promise.reject(new Error('decode failed')),
        })
      )
    ).rejects.toThrow('decode failed');
  });

  it('rejects a complete image with naturalWidth 0 when decode() is missing', async () => {
    await expect(waitUntilDecoded(stubImage({ complete: true, naturalWidth: 0 }))).rejects.toThrow(
      'image failed to decode'
    );
  });

  it('rejects when the load/error fallback gets an error event', async () => {
    const img = stubImage({ complete: false });
    const pending = waitUntilDecoded(img);
    (img as DecodableImage & { emit: (type: string) => void }).emit('error');
    await expect(pending).rejects.toThrow('image failed to load');
  });
});

describe('resolveHoverPlay', () => {
  it('does not reveal until decode resolves (decode-before-fade)', async () => {
    let finish!: () => void;
    const img = stubImage({
      naturalWidth: 32,
      decode: () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    });
    const pending = resolveHoverPlay(img, 'hover/a.jpg', () => ({
      currentSrc: 'hover/a.jpg',
      isVisible: true,
    }));
    const probe = vi.fn();
    void pending.then(probe);

    await Promise.resolve();
    expect(probe).not.toHaveBeenCalled();

    finish();
    await expect(pending).resolves.toBe('reveal');
  });

  it('aborts on decode failure so the player can dispatch video-fade-out-complete', async () => {
    const decision = await resolveHoverPlay(
      stubImage({
        decode: () => Promise.reject(new Error('404')),
      }),
      'hover/missing.jpg',
      () => ({ currentSrc: 'hover/missing.jpg', isVisible: true })
    );
    expect(decision).toBe('abort');
  });

  it('aborts when decode succeeds but naturalWidth is 0', async () => {
    const decision = await resolveHoverPlay(
      stubImage({
        naturalWidth: 0,
        decode: () => Promise.resolve(),
      }),
      'hover/empty.jpg',
      () => ({ currentSrc: 'hover/empty.jpg', isVisible: true })
    );
    expect(decision).toBe('abort');
  });

  it('returns stale (not abort) when stop/play raced ahead during decode', async () => {
    const decision = await resolveHoverPlay(
      stubImage({
        naturalWidth: 32,
        decode: () => Promise.resolve(),
      }),
      'hover/old.jpg',
      () => ({ currentSrc: 'hover/new.jpg', isVisible: true })
    );
    expect(decision).toBe('stale');
    expect(shouldAbortFailedLoad('hover/new.jpg', 'hover/old.jpg')).toBe(false);
  });

  it('returns stale when the user already left (isVisible false)', async () => {
    const decision = await resolveHoverPlay(
      stubImage({
        naturalWidth: 32,
        decode: () => Promise.resolve(),
      }),
      'hover/a.jpg',
      () => ({ currentSrc: '', isVisible: false })
    );
    expect(decision).toBe('stale');
  });
});

describe('hover CORS cache fallback', () => {
  it('offers a stable query that misses a no-CORS preload cache entry', () => {
    resetHoverCorsFallback();
    const src = 'https://cdn.example/hover/langart.jpg';
    expect(hoverCorsFallbackSrc(src)).toBe(`${src}?cors=1`);
    expect(hoverSrcCandidates(src)).toEqual([src, `${src}?cors=1`]);
    expect(hoverCorsFallbackSrc(`${src}?w=1`)).toBe(`${src}?w=1&cors=1`);
  });

  it('skips the poisoned URL after the first CORS failure in the session', () => {
    resetHoverCorsFallback();
    const src = 'https://cdn.example/hover/langart.jpg';
    rememberHoverCorsFallback(src);
    expect(hoverSrcCandidates(src)).toEqual([`${src}?cors=1`]);
    expect(matchesHoverImageSrc(`${src}?cors=1`, src, 'https://portfolio.example')).toBe(true);
    resetHoverCorsFallback();
  });
});

describe('dispatchHoverBackgroundGone', () => {
  it('dispatches video-fade-out-complete so the directory can drop the halo (has-bg)', () => {
    const gone = vi.fn();
    window.addEventListener('video-fade-out-complete', gone);
    dispatchHoverBackgroundGone();
    expect(gone).toHaveBeenCalledOnce();
    window.removeEventListener('video-fade-out-complete', gone);
  });
});

describe('hover background fade (#527)', () => {
  it('fades out in 0.2 s power2.out, so the background is gone ~280 ms after leave', () => {
    expect(HOVER_BG_FADE_OUT).toEqual({ duration: 0.2, ease: 'power2.out' });
    expect(HOVER_DEBOUNCE_MS + HOVER_BG_FADE_OUT.duration * 1000).toBe(280);
  });

  it('keeps the fade-in at 0.3 s power2.out', () => {
    expect(HOVER_BG_FADE_IN).toEqual({ duration: 0.3, ease: 'power2.out' });
  });
});
