import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  bindGifPlayback,
  GIF_PLAYBACK_EVENTS,
  GifFrameScheduler,
  gifDelayToMs,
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
});

describe('gifDelayToMs', () => {
  it('uses gifuct-js delay as ms with a minimum fallback', () => {
    expect(gifDelayToMs(50)).toBe(50);
    expect(gifDelayToMs(100)).toBe(100);
    expect(gifDelayToMs(0)).toBe(100);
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
