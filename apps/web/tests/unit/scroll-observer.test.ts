import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  bindScrollObserver,
  SCROLL_OBSERVER_EVENTS,
} from '../../src/components/ui/ScrollObserver/scroll-observer';

describe('bindScrollObserver', () => {
  let host: HTMLElement;

  beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
  });

  afterEach(() => {
    host.remove();
    vi.useRealTimers();
  });

  function wheel(deltaY: number) {
    window.dispatchEvent(new WheelEvent('wheel', { deltaY, bubbles: true, cancelable: true }));
  }

  it('invokes onScrollUp and onScrollDown for wheel direction', () => {
    const onScrollUp = vi.fn();
    const onScrollDown = vi.fn();
    const dispose = bindScrollObserver(host, { onScrollUp, onScrollDown });

    wheel(-10);
    wheel(20);

    expect(onScrollUp).toHaveBeenCalledTimes(1);
    expect(onScrollUp).toHaveBeenCalledWith({ deltaY: -10 });
    expect(onScrollDown).toHaveBeenCalledTimes(1);
    expect(onScrollDown).toHaveBeenCalledWith({ deltaY: 20 });

    dispose();
  });

  it('invokes onScroll for any non-zero wheel delta', () => {
    const onScroll = vi.fn();
    const dispose = bindScrollObserver(host, { onScroll });

    wheel(-5);
    wheel(8);
    wheel(0);

    expect(onScroll).toHaveBeenCalledTimes(2);
    expect(onScroll).toHaveBeenNthCalledWith(1, { deltaY: -5 });
    expect(onScroll).toHaveBeenNthCalledWith(2, { deltaY: 8 });

    dispose();
  });

  it('dispatches custom events on the host element', () => {
    const onUp = vi.fn();
    const onDown = vi.fn();
    const onAny = vi.fn();
    const onIdle = vi.fn();

    host.addEventListener(SCROLL_OBSERVER_EVENTS.up, onUp);
    host.addEventListener(SCROLL_OBSERVER_EVENTS.down, onDown);
    host.addEventListener(SCROLL_OBSERVER_EVENTS.scroll, onAny);
    host.addEventListener(SCROLL_OBSERVER_EVENTS.idle, onIdle);

    vi.useFakeTimers();
    const dispose = bindScrollObserver(host, { idleMs: 100 });

    wheel(12);
    expect(onDown).toHaveBeenCalledTimes(1);
    expect(onAny).toHaveBeenCalledTimes(1);
    expect(onIdle).not.toHaveBeenCalled();

    vi.advanceTimersByTime(100);
    expect(onIdle).toHaveBeenCalledTimes(1);

    dispose();
  });

  it('removes the wheel listener on dispose', () => {
    const onScrollDown = vi.fn();
    const dispose = bindScrollObserver(host, { onScrollDown });

    wheel(4);
    expect(onScrollDown).toHaveBeenCalledTimes(1);

    dispose();
    onScrollDown.mockClear();
    wheel(4);
    expect(onScrollDown).not.toHaveBeenCalled();
  });
});
