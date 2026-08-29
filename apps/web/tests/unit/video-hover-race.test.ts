import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  HOVER_DEBOUNCE_MS,
  hideVideoHover,
  resetVideoHoverTimers,
  showVideoHover,
} from '../../src/lib/video-hover';

describe('Video Hover Anti-Race Condition (ADR 003 / ADR 007)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    resetVideoHoverTimers();
  });

  afterEach(() => {
    resetVideoHoverTimers();
    vi.useRealTimers();
  });

  it('should cancel video-stop if a new show arrives within the debounce window', () => {
    const stopHandler = vi.fn();
    const playHandler = vi.fn();
    window.addEventListener('video-stop', stopHandler);
    window.addEventListener('video-play', playHandler);

    showVideoHover('a.gif');
    hideVideoHover();
    vi.advanceTimersByTime(HOVER_DEBOUNCE_MS / 2);
    showVideoHover('b.gif');
    vi.advanceTimersByTime(HOVER_DEBOUNCE_MS + 20);

    expect(stopHandler).not.toHaveBeenCalled();
    expect(playHandler).toHaveBeenCalledTimes(2);
    expect(playHandler.mock.calls[1]?.[0]).toMatchObject({ detail: { src: 'b.gif' } });

    window.removeEventListener('video-stop', stopHandler);
    window.removeEventListener('video-play', playHandler);
  });

  it('should emit video-stop after debounce completes without interruption', () => {
    const stopHandler = vi.fn();
    window.addEventListener('video-stop', stopHandler);

    showVideoHover('a.gif');
    hideVideoHover();
    vi.advanceTimersByTime(HOVER_DEBOUNCE_MS + 20);

    expect(stopHandler).toHaveBeenCalledOnce();

    window.removeEventListener('video-stop', stopHandler);
  });

  it('should not emit video-stop before the debounce window elapses', () => {
    const stopHandler = vi.fn();
    window.addEventListener('video-stop', stopHandler);

    hideVideoHover();
    vi.advanceTimersByTime(HOVER_DEBOUNCE_MS - 1);
    expect(stopHandler).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(stopHandler).toHaveBeenCalledOnce();

    window.removeEventListener('video-stop', stopHandler);
  });
});
