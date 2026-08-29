import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createPixelTrail,
  PIXEL_TRAIL_DEFAULTS,
  PIXEL_TRAIL_SCROLL_BURST,
  ROTATE_PIXEL_TRAIL_EVERY_DEG,
} from '../../src/lib/pixel-trail';

describe('PIXEL_TRAIL_DEFAULTS density', () => {
  it('keeps denser mouse-trail knobs than the original 1 / 16 / 28', () => {
    expect(PIXEL_TRAIL_DEFAULTS.density).toBe(3);
    expect(PIXEL_TRAIL_DEFAULTS.minDistance).toBe(8);
    expect(PIXEL_TRAIL_DEFAULTS.pointerThrottleMs).toBe(18);
    expect(PIXEL_TRAIL_DEFAULTS.emitCount).toBe(16);
  });

  it('shares scroll-burst defaults for chaveiro and RotateOnScroll', () => {
    expect(PIXEL_TRAIL_SCROLL_BURST.mode).toBe('pop');
    expect(PIXEL_TRAIL_SCROLL_BURST.count).toBe(16);
    expect(ROTATE_PIXEL_TRAIL_EVERY_DEG).toBe(6);
  });
});

describe('createPixelTrail idle rAF', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('does not schedule rAF until particles spawn, and stops when empty', () => {
    const container = document.createElement('div');
    Object.defineProperty(container, 'getBoundingClientRect', {
      value: () => ({
        left: 0,
        top: 0,
        width: 200,
        height: 200,
        right: 200,
        bottom: 200,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }),
    });
    document.body.appendChild(container);

    const ctx = {
      setTransform: vi.fn(),
      clearRect: vi.fn(),
      fillRect: vi.fn(),
      globalAlpha: 1,
      fillStyle: '',
    };

    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      ctx as unknown as CanvasRenderingContext2D
    );

    const rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(1);
    const cancelSpy = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => undefined);

    const handle = createPixelTrail({ container, density: 2, minDistance: 0 });
    expect(rafSpy).not.toHaveBeenCalled();

    window.dispatchEvent(new PointerEvent('pointermove', { clientX: 40, clientY: 40 }));
    expect(rafSpy).toHaveBeenCalled();

    handle.dispose();
    expect(cancelSpy).toHaveBeenCalled();
    container.remove();
  });
});
