import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SCROLL_OBSERVER_EVENTS } from '../../src/components/ui/ScrollObserver/scroll-observer';
import {
  bindTiltOnScroll,
  initTiltOnScroll,
  readTiltAngle,
  readTiltFade,
  readTiltInvert,
  readTiltPivot,
  readTiltSpeed,
  resolveTiltOnScrollHost,
  resolveTiltPivot,
  TILT_ON_SCROLL_DEFAULTS,
} from '../../src/components/ui/TiltOnScroll/tilt-on-scroll';
import { normalizeTiltFade } from '../../src/components/ui/TiltOnScroll/tilt-on-scroll-params';

vi.mock('gsap', () => {
  const gsap = {
    killTweensOf: vi.fn(),
    set: vi.fn(),
    to: vi.fn(),
  };
  return { gsap };
});

import { gsap } from 'gsap';

describe('resolveTiltPivot', () => {
  it('maps center and top presets (TiltOnScroll vs chaveiro)', () => {
    expect(resolveTiltPivot('center')).toBe('50% 50%');
    expect(resolveTiltPivot('top')).toBe('50% 0%');
    expect(resolveTiltPivot(undefined)).toBe('50% 50%');
  });

  it('passes through raw CSS transform-origin values', () => {
    expect(resolveTiltPivot('20% 40%')).toBe('20% 40%');
    expect(resolveTiltPivot('top center')).toBe('top center');
  });
});

describe('resolveTiltOnScrollHost', () => {
  afterEach(() => {
    document.body.replaceChildren();
  });

  it('prefers #home-container when the target is on Home', () => {
    const home = document.createElement('div');
    home.id = 'home-container';
    const nestedObserver = document.createElement('div');
    nestedObserver.setAttribute('data-scroll-observer', '');
    const target = document.createElement('div');
    target.setAttribute('data-tilt-on-scroll', '');
    nestedObserver.appendChild(target);
    home.appendChild(nestedObserver);
    document.body.appendChild(home);

    expect(resolveTiltOnScrollHost(target)).toBe(home);
  });

  it('falls back to nearest data-scroll-observer outside Home', () => {
    const observer = document.createElement('div');
    observer.setAttribute('data-scroll-observer', '');
    const target = document.createElement('div');
    target.setAttribute('data-tilt-on-scroll', '');
    observer.appendChild(target);
    document.body.appendChild(observer);

    expect(resolveTiltOnScrollHost(target)).toBe(observer);
  });
});

describe('readTilt* data attributes', () => {
  it('reads angle, speed, pivot, and fade with defaults', () => {
    const el = document.createElement('div');
    expect(readTiltAngle(el)).toBe(TILT_ON_SCROLL_DEFAULTS.angle);
    expect(readTiltSpeed(el)).toBe(TILT_ON_SCROLL_DEFAULTS.speed);
    expect(readTiltPivot(el)).toBe('50% 50%');
    expect(readTiltFade(el)).toBe(TILT_ON_SCROLL_DEFAULTS.fade);
    expect(readTiltInvert(el)).toBe(false);

    el.dataset.tiltAngle = '12';
    el.dataset.tiltSpeed = '0.6';
    el.dataset.tiltPivot = 'top';
    el.dataset.tiltFade = '0.4';
    el.dataset.tiltInvert = 'true';
    expect(readTiltAngle(el)).toBe(12);
    expect(readTiltSpeed(el)).toBe(0.6);
    expect(readTiltPivot(el)).toBe('50% 0%');
    expect(readTiltFade(el)).toBe(0.4);
    expect(readTiltInvert(el)).toBe(true);
  });

  it('clamps fade to 0–1', () => {
    const el = document.createElement('div');
    el.dataset.tiltFade = '2';
    expect(readTiltFade(el)).toBe(1);
    el.dataset.tiltFade = '-0.5';
    expect(readTiltFade(el)).toBe(0);
  });

  it('treats data-tilt-fade="false" as 0 and "true" as default', () => {
    const el = document.createElement('div');
    el.dataset.tiltFade = 'false';
    expect(readTiltFade(el)).toBe(0);
    el.dataset.tiltFade = 'true';
    expect(readTiltFade(el)).toBe(TILT_ON_SCROLL_DEFAULTS.fade);
  });

  it('normalizeTiltFade maps false/0 to no opacity drop', () => {
    expect(normalizeTiltFade(false)).toBe(0);
    expect(normalizeTiltFade(0)).toBe(0);
    expect(normalizeTiltFade(true)).toBe(TILT_ON_SCROLL_DEFAULTS.fade);
    expect(normalizeTiltFade(undefined)).toBe(TILT_ON_SCROLL_DEFAULTS.fade);
    expect(normalizeTiltFade(0.4)).toBe(0.4);
    expect(normalizeTiltFade(2)).toBe(1);
  });

  it('treats only data-tilt-invert="true" as inverted', () => {
    const el = document.createElement('div');
    expect(readTiltInvert(el)).toBe(false);
    el.dataset.tiltInvert = 'false';
    expect(readTiltInvert(el)).toBe(false);
    el.dataset.tiltInvert = '1';
    expect(readTiltInvert(el)).toBe(false);
    el.dataset.tiltInvert = 'true';
    expect(readTiltInvert(el)).toBe(true);
  });
});

describe('bindTiltOnScroll', () => {
  let observer: HTMLElement;
  let target: HTMLElement;

  beforeEach(() => {
    vi.clearAllMocks();
    observer = document.createElement('div');
    observer.setAttribute('data-scroll-observer', '');
    target = document.createElement('div');
    target.setAttribute('data-tilt-on-scroll', '');
    target.dataset.tiltAngle = '8';
    target.dataset.tiltSpeed = '0.45';
    target.dataset.tiltPivot = 'center';
    target.dataset.tiltFade = '0.55';
    observer.appendChild(target);
    document.body.appendChild(observer);
  });

  afterEach(() => {
    observer.remove();
    document.getElementById('home-container')?.remove();
  });

  it('tweens to +angle on scroll-up and -angle on scroll-down from center', () => {
    const dispose = bindTiltOnScroll(target, {
      prefersReducedMotion: false,
    });

    observer.dispatchEvent(new CustomEvent(SCROLL_OBSERVER_EVENTS.up));
    expect(target.dataset.scrollTilt).toBe('up');
    expect(target.style.getPropertyValue('--tilt-on-scroll-fade')).toBe('0.55');
    expect(gsap.to).toHaveBeenCalledWith(
      target,
      expect.objectContaining({
        rotation: 8,
        transformOrigin: '50% 50%',
        duration: 0.45,
        '--tilt-on-scroll-tilt': 1,
      })
    );

    observer.dispatchEvent(new CustomEvent(SCROLL_OBSERVER_EVENTS.down));
    expect(target.dataset.scrollTilt).toBe('down');
    expect(gsap.to).toHaveBeenCalledWith(
      target,
      expect.objectContaining({
        rotation: -8,
        transformOrigin: '50% 50%',
        duration: 0.45,
        '--tilt-on-scroll-tilt': 1,
      })
    );

    observer.dispatchEvent(new CustomEvent(SCROLL_OBSERVER_EVENTS.idle));
    expect(target.dataset.scrollTilt).toBe('idle');
    expect(gsap.to).toHaveBeenCalledWith(
      target,
      expect.objectContaining({
        rotation: 0,
        '--tilt-on-scroll-tilt': 0,
      })
    );

    dispose();
  });

  it('attaches to #home-container when present and applies tilt on its events', () => {
    const home = document.createElement('div');
    home.id = 'home-container';
    home.appendChild(observer);
    document.body.appendChild(home);

    bindTiltOnScroll(target, { prefersReducedMotion: true });
    vi.clearAllMocks();

    home.dispatchEvent(new CustomEvent(SCROLL_OBSERVER_EVENTS.down));
    expect(target.dataset.scrollTilt).toBe('down');
    expect(gsap.set).toHaveBeenCalledWith(
      target,
      expect.objectContaining({
        rotation: -8,
        '--tilt-on-scroll-tilt': 1,
      })
    );

    // Nested observer must not be the host — events there should not fire handlers.
    vi.clearAllMocks();
    observer.dispatchEvent(new CustomEvent(SCROLL_OBSERVER_EVENTS.up));
    expect(gsap.set).not.toHaveBeenCalled();
    expect(target.dataset.scrollTilt).toBe('down');
  });

  it('uses set instead of to when prefers-reduced-motion', () => {
    bindTiltOnScroll(target, { prefersReducedMotion: true });
    vi.clearAllMocks();

    observer.dispatchEvent(new CustomEvent(SCROLL_OBSERVER_EVENTS.up));
    expect(gsap.set).toHaveBeenCalledWith(
      target,
      expect.objectContaining({
        rotation: 8,
        transformOrigin: '50% 50%',
        '--tilt-on-scroll-tilt': 1,
      })
    );
    expect(gsap.to).not.toHaveBeenCalled();
  });

  it('negates rotation when data-tilt-invert is true', () => {
    target.dataset.tiltInvert = 'true';
    const dispose = bindTiltOnScroll(target, {
      prefersReducedMotion: false,
    });

    observer.dispatchEvent(new CustomEvent(SCROLL_OBSERVER_EVENTS.up));
    expect(target.dataset.scrollTilt).toBe('up');
    expect(gsap.to).toHaveBeenCalledWith(
      target,
      expect.objectContaining({
        rotation: -8,
        transformOrigin: '50% 50%',
        '--tilt-on-scroll-tilt': 1,
      })
    );

    observer.dispatchEvent(new CustomEvent(SCROLL_OBSERVER_EVENTS.down));
    expect(target.dataset.scrollTilt).toBe('down');
    expect(gsap.to).toHaveBeenCalledWith(
      target,
      expect.objectContaining({
        rotation: 8,
        transformOrigin: '50% 50%',
        '--tilt-on-scroll-tilt': 1,
      })
    );

    dispose();
  });

  it('keeps tilt rotation when fade is 0 (no opacity drop)', () => {
    target.dataset.tiltFade = '0';
    const dispose = bindTiltOnScroll(target, {
      prefersReducedMotion: false,
    });

    observer.dispatchEvent(new CustomEvent(SCROLL_OBSERVER_EVENTS.up));
    expect(target.dataset.scrollTilt).toBe('up');
    expect(target.style.getPropertyValue('--tilt-on-scroll-fade')).toBe('0');
    expect(gsap.to).toHaveBeenCalledWith(
      target,
      expect.objectContaining({
        rotation: 8,
        transformOrigin: '50% 50%',
        duration: 0.45,
        '--tilt-on-scroll-tilt': 1,
      })
    );

    dispose();
  });

  it('keeps default signs when data-tilt-invert is false', () => {
    target.dataset.tiltInvert = 'false';
    bindTiltOnScroll(target, { prefersReducedMotion: true });
    vi.clearAllMocks();

    observer.dispatchEvent(new CustomEvent(SCROLL_OBSERVER_EVENTS.up));
    expect(gsap.set).toHaveBeenCalledWith(target, expect.objectContaining({ rotation: 8 }));

    observer.dispatchEvent(new CustomEvent(SCROLL_OBSERVER_EVENTS.down));
    expect(gsap.set).toHaveBeenCalledWith(target, expect.objectContaining({ rotation: -8 }));
  });
});

describe('initTiltOnScroll', () => {
  afterEach(() => {
    document.body.replaceChildren();
  });

  it('binds all targets nested under scroll observers', () => {
    const wrap = document.createElement('div');
    wrap.innerHTML = `
      <div data-scroll-observer>
        <div data-tilt-on-scroll data-tilt-pivot="center"></div>
      </div>
      <div data-scroll-observer>
        <div data-tilt-on-scroll data-tilt-pivot="center"></div>
      </div>
      <div data-tilt-on-scroll></div>
    `;
    document.body.appendChild(wrap);

    const dispose = initTiltOnScroll();
    const bound = wrap.querySelectorAll('[data-tilt-bound="true"]');
    expect(bound).toHaveLength(2);

    dispose();
    expect(wrap.querySelectorAll('[data-tilt-bound]')).toHaveLength(0);
  });

  it('binds Home targets via #home-container even with nested observers', () => {
    const home = document.createElement('div');
    home.id = 'home-container';
    home.innerHTML = `
      <div data-scroll-observer>
        <div data-tilt-on-scroll></div>
      </div>
      <div data-scroll-observer>
        <div data-tilt-on-scroll></div>
      </div>
    `;
    document.body.appendChild(home);

    const dispose = initTiltOnScroll();
    expect(home.querySelectorAll('[data-tilt-bound="true"]')).toHaveLength(2);
    dispose();
  });
});
