import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  bindRotateOnScroll,
  hasRotatePixelTrail,
  initRotateOnScroll,
  ROTATE_ON_SCROLL_DEFAULTS,
  readRotateDirection,
  readRotatePivot,
  readRotatePixelTrailCount,
  readRotatePixelTrailEveryDegrees,
  readRotateSpeed,
  resolveRotateOnScrollHost,
  resolveRotatePivot,
  rotationDeltaFromScroll,
  scrollBiasXFromDeltaY,
} from '../../src/components/ui/RotateOnScroll/rotate-on-scroll';
import { SCROLL_OBSERVER_EVENTS } from '../../src/components/ui/ScrollObserver/scroll-observer';
import {
  PIXEL_TRAIL_SCROLL_BURST,
  ROTATE_PIXEL_TRAIL_EVERY_DEG,
} from '../../src/lib/pixel-trail';

const emitFromElement = vi.fn();

vi.mock('gsap', () => {
  const gsap = {
    killTweensOf: vi.fn(),
    set: vi.fn(),
    to: vi.fn(),
  };
  return { gsap };
});

vi.mock('../../src/lib/pixel-trail', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/lib/pixel-trail')>();
  return {
    ...actual,
    getPixelTrail: () => ({
      dispose: () => undefined,
      emitFromElement,
    }),
  };
});

import { gsap } from 'gsap';

function dispatchScroll(host: HTMLElement, deltaY: number) {
  host.dispatchEvent(
    new CustomEvent(SCROLL_OBSERVER_EVENTS.scroll, {
      detail: { deltaY },
    })
  );
}

describe('resolveRotatePivot', () => {
  it('reuses TiltOnScroll pivot presets', () => {
    expect(resolveRotatePivot('center')).toBe('50% 50%');
    expect(resolveRotatePivot('top')).toBe('50% 0%');
    expect(resolveRotatePivot(undefined)).toBe('50% 50%');
  });

  it('passes through raw CSS transform-origin values', () => {
    expect(resolveRotatePivot('20% 40%')).toBe('20% 40%');
  });
});

describe('ROTATE_ON_SCROLL_DEFAULTS', () => {
  it('keeps halved default speed (degrees per |deltaY|)', () => {
    expect(ROTATE_ON_SCROLL_DEFAULTS.speed).toBe(0.075);
  });
});

describe('rotationDeltaFromScroll', () => {
  it('uses absolute delta so up and down spin the same way for a direction', () => {
    expect(rotationDeltaFromScroll(100, 0.075, 'clockwise')).toBe(7.5);
    expect(rotationDeltaFromScroll(-100, 0.075, 'clockwise')).toBe(7.5);
  });

  it('negates for counterclockwise', () => {
    expect(rotationDeltaFromScroll(100, 0.075, 'counterclockwise')).toBe(-7.5);
    expect(rotationDeltaFromScroll(-50, 0.2, 'counterclockwise')).toBe(-10);
  });

  it('returns 0 for zero/invalid inputs', () => {
    expect(rotationDeltaFromScroll(0, 0.075, 'clockwise')).toBe(0);
    expect(rotationDeltaFromScroll(100, 0, 'clockwise')).toBe(0);
    expect(rotationDeltaFromScroll(Number.NaN, 0.075, 'clockwise')).toBe(0);
  });
});

describe('resolveRotateOnScrollHost', () => {
  afterEach(() => {
    document.body.replaceChildren();
  });

  it('prefers #home-container when the target is on Home', () => {
    const home = document.createElement('div');
    home.id = 'home-container';
    const nestedObserver = document.createElement('div');
    nestedObserver.setAttribute('data-scroll-observer', '');
    const target = document.createElement('div');
    target.setAttribute('data-rotate-on-scroll', '');
    nestedObserver.appendChild(target);
    home.appendChild(nestedObserver);
    document.body.appendChild(home);

    expect(resolveRotateOnScrollHost(target)).toBe(home);
  });

  it('falls back to nearest data-scroll-observer outside Home', () => {
    const observer = document.createElement('div');
    observer.setAttribute('data-scroll-observer', '');
    const target = document.createElement('div');
    target.setAttribute('data-rotate-on-scroll', '');
    observer.appendChild(target);
    document.body.appendChild(observer);

    expect(resolveRotateOnScrollHost(target)).toBe(observer);
  });
});

describe('readRotate* data attributes', () => {
  it('reads speed, pivot, and direction with defaults', () => {
    const el = document.createElement('div');
    expect(readRotateSpeed(el)).toBe(ROTATE_ON_SCROLL_DEFAULTS.speed);
    expect(readRotatePivot(el)).toBe('50% 50%');
    expect(readRotateDirection(el)).toBe('clockwise');

    el.dataset.rotateSpeed = '0.25';
    el.dataset.rotatePivot = 'top';
    el.dataset.rotateDirection = 'counterclockwise';
    expect(readRotateSpeed(el)).toBe(0.25);
    expect(readRotatePivot(el)).toBe('50% 0%');
    expect(readRotateDirection(el)).toBe('counterclockwise');
  });

  it('accepts ccw alias and defaults invalid direction to clockwise', () => {
    const el = document.createElement('div');
    el.dataset.rotateDirection = 'ccw';
    expect(readRotateDirection(el)).toBe('counterclockwise');
    el.dataset.rotateDirection = 'spinny';
    expect(readRotateDirection(el)).toBe('clockwise');
  });

  it('reads PixelTrail every-degrees and count with shared defaults', () => {
    const el = document.createElement('div');
    expect(readRotatePixelTrailEveryDegrees(el)).toBe(ROTATE_PIXEL_TRAIL_EVERY_DEG);
    expect(readRotatePixelTrailCount(el)).toBe(PIXEL_TRAIL_SCROLL_BURST.count);
    expect(ROTATE_ON_SCROLL_DEFAULTS.pixelTrailEveryDegrees).toBe(ROTATE_PIXEL_TRAIL_EVERY_DEG);
    expect(ROTATE_ON_SCROLL_DEFAULTS.pixelTrailCount).toBe(PIXEL_TRAIL_SCROLL_BURST.count);

    el.dataset.rotatePixelTrailEveryDeg = '30';
    el.dataset.rotatePixelTrailCount = '3';
    expect(readRotatePixelTrailEveryDegrees(el)).toBe(30);
    expect(readRotatePixelTrailCount(el)).toBe(3);

    el.dataset.rotatePixelTrailEveryDeg = '0';
    el.dataset.rotatePixelTrailCount = '-1';
    expect(readRotatePixelTrailEveryDegrees(el)).toBe(ROTATE_PIXEL_TRAIL_EVERY_DEG);
    expect(readRotatePixelTrailCount(el)).toBe(PIXEL_TRAIL_SCROLL_BURST.count);
  });
});

describe('hasRotatePixelTrail / scrollBiasXFromDeltaY', () => {
  it('detects data-rotate-pixel-trail presence', () => {
    const el = document.createElement('div');
    expect(hasRotatePixelTrail(el)).toBe(false);
    el.setAttribute('data-rotate-pixel-trail', '');
    expect(hasRotatePixelTrail(el)).toBe(true);
  });

  it('matches chaveiro bias (up → +1, down → -1)', () => {
    expect(scrollBiasXFromDeltaY(-100)).toBe(1);
    expect(scrollBiasXFromDeltaY(100)).toBe(-1);
    expect(scrollBiasXFromDeltaY(0)).toBe(0);
  });
});

describe('bindRotateOnScroll', () => {
  let observer: HTMLElement;
  let target: HTMLElement;

  beforeEach(() => {
    vi.clearAllMocks();
    emitFromElement.mockClear();
    observer = document.createElement('div');
    observer.setAttribute('data-scroll-observer', '');
    target = document.createElement('div');
    target.setAttribute('data-rotate-on-scroll', '');
    target.dataset.rotateSpeed = '0.075';
    target.dataset.rotatePivot = 'center';
    target.dataset.rotateDirection = 'clockwise';
    observer.appendChild(target);
    document.body.appendChild(observer);
  });

  afterEach(() => {
    observer.remove();
    document.getElementById('home-container')?.remove();
  });

  it('accumulates rotation continuously on scroll in any direction', () => {
    const dispose = bindRotateOnScroll(target, {
      prefersReducedMotion: false,
    });
    vi.clearAllMocks();

    dispatchScroll(observer, 100);
    expect(target.dataset.scrollRotate).toBe('spinning');
    expect(gsap.to).toHaveBeenCalledWith(
      target,
      expect.objectContaining({
        rotation: 7.5,
        transformOrigin: '50% 50%',
      })
    );

    dispatchScroll(observer, -100);
    expect(gsap.to).toHaveBeenCalledWith(
      target,
      expect.objectContaining({
        rotation: 15,
      })
    );

    dispose();
  });

  it('spins counterclockwise when direction is counterclockwise', () => {
    target.dataset.rotateDirection = 'counterclockwise';
    bindRotateOnScroll(target, { prefersReducedMotion: true });
    vi.clearAllMocks();

    dispatchScroll(observer, 100);
    expect(gsap.set).toHaveBeenCalledWith(
      target,
      expect.objectContaining({
        rotation: -7.5,
      })
    );

    dispatchScroll(observer, 50);
    expect(gsap.set).toHaveBeenCalledWith(
      target,
      expect.objectContaining({
        rotation: -11.25,
      })
    );
  });

  it('leaves the last angle on idle (does not reset to 0)', () => {
    bindRotateOnScroll(target, { prefersReducedMotion: true });
    vi.clearAllMocks();

    dispatchScroll(observer, 100);
    expect(gsap.set).toHaveBeenCalledWith(target, expect.objectContaining({ rotation: 7.5 }));

    vi.clearAllMocks();
    observer.dispatchEvent(new CustomEvent(SCROLL_OBSERVER_EVENTS.idle));
    expect(target.dataset.scrollRotate).toBe('idle');
    expect(gsap.set).not.toHaveBeenCalled();
    expect(gsap.to).not.toHaveBeenCalled();
  });

  it('attaches to #home-container when present', () => {
    const home = document.createElement('div');
    home.id = 'home-container';
    home.appendChild(observer);
    document.body.appendChild(home);

    bindRotateOnScroll(target, { prefersReducedMotion: true });
    vi.clearAllMocks();

    dispatchScroll(home, 100);
    expect(target.dataset.scrollRotate).toBe('spinning');
    expect(gsap.set).toHaveBeenCalledWith(target, expect.objectContaining({ rotation: 7.5 }));

    vi.clearAllMocks();
    dispatchScroll(observer, 100);
    expect(gsap.set).not.toHaveBeenCalled();
  });

  it('uses set instead of to when prefers-reduced-motion', () => {
    bindRotateOnScroll(target, { prefersReducedMotion: true });
    vi.clearAllMocks();

    dispatchScroll(observer, 80);
    expect(gsap.set).toHaveBeenCalledWith(
      target,
      expect.objectContaining({
        rotation: 6,
        transformOrigin: '50% 50%',
      })
    );
    expect(gsap.to).not.toHaveBeenCalled();
  });

  it('does not emit PixelTrail without data-rotate-pixel-trail', () => {
    bindRotateOnScroll(target, { prefersReducedMotion: false });
    dispatchScroll(observer, 200);
    expect(emitFromElement).not.toHaveBeenCalled();
  });

  it('emits chaveiro-style PixelTrail bursts after enough rotation delta', () => {
    target.setAttribute('data-rotate-pixel-trail', '');
    // speed 0.075 → deltaY 100 = 7.5° (>= ROTATE_PIXEL_TRAIL_EVERY_DEG)
    expect(7.5).toBeGreaterThanOrEqual(ROTATE_PIXEL_TRAIL_EVERY_DEG);

    bindRotateOnScroll(target, { prefersReducedMotion: false });
    dispatchScroll(observer, -100);

    expect(emitFromElement).toHaveBeenCalledTimes(1);
    expect(emitFromElement).toHaveBeenCalledWith(
      target,
      expect.objectContaining({
        mode: PIXEL_TRAIL_SCROLL_BURST.mode,
        count: PIXEL_TRAIL_SCROLL_BURST.count,
        biasX: 1,
      })
    );
  });

  it('honors per-target PixelTrail every-degrees and count', () => {
    target.setAttribute('data-rotate-pixel-trail', '');
    target.dataset.rotatePixelTrailEveryDeg = '30';
    target.dataset.rotatePixelTrailCount = '3';
    // speed 0.075 → deltaY 100 = 7.5° (< 30°): no emit yet
    bindRotateOnScroll(target, { prefersReducedMotion: false });
    dispatchScroll(observer, -100);
    expect(emitFromElement).not.toHaveBeenCalled();

    // Accumulate past 30°: 7.5 × 4 = 30°
    dispatchScroll(observer, -100);
    dispatchScroll(observer, -100);
    dispatchScroll(observer, -100);
    expect(emitFromElement).toHaveBeenCalledTimes(1);
    expect(emitFromElement).toHaveBeenCalledWith(
      target,
      expect.objectContaining({
        mode: PIXEL_TRAIL_SCROLL_BURST.mode,
        count: 3,
        biasX: 1,
      })
    );
  });

  it('skips PixelTrail emit when prefers-reduced-motion', () => {
    target.setAttribute('data-rotate-pixel-trail', '');
    bindRotateOnScroll(target, { prefersReducedMotion: true });
    dispatchScroll(observer, 200);
    expect(emitFromElement).not.toHaveBeenCalled();
  });
});

describe('initRotateOnScroll', () => {
  afterEach(() => {
    document.body.replaceChildren();
  });

  it('binds all targets nested under scroll observers', () => {
    const wrap = document.createElement('div');
    wrap.innerHTML = `
      <div data-scroll-observer>
        <div data-rotate-on-scroll data-rotate-pivot="center"></div>
      </div>
      <div data-scroll-observer>
        <div data-rotate-on-scroll data-rotate-pivot="center"></div>
      </div>
      <div data-rotate-on-scroll></div>
    `;
    document.body.appendChild(wrap);

    const dispose = initRotateOnScroll();
    const bound = wrap.querySelectorAll('[data-rotate-bound="true"]');
    expect(bound).toHaveLength(2);

    dispose();
    expect(wrap.querySelectorAll('[data-rotate-bound]')).toHaveLength(0);
  });

  it('binds Home targets via #home-container even with nested observers', () => {
    const home = document.createElement('div');
    home.id = 'home-container';
    home.innerHTML = `
      <div data-scroll-observer>
        <div data-rotate-on-scroll></div>
      </div>
      <div data-scroll-observer>
        <div data-rotate-on-scroll></div>
      </div>
    `;
    document.body.appendChild(home);

    const dispose = initRotateOnScroll();
    expect(home.querySelectorAll('[data-rotate-bound="true"]')).toHaveLength(2);
    dispose();
  });
});
