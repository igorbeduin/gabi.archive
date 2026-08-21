import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SCROLL_OBSERVER_EVENTS } from '../../src/components/ui/ScrollObserver/scroll-observer';
import {
  bindStarredLabelScrollRotation,
  initStarredLabelScrollRotations,
  readScrollAngle,
  readScrollPivot,
  readScrollSpeed,
  readScrollTiltFade,
  readScrollTiltInvert,
  resolveScrollPivot,
  resolveStarredLabelScrollHost,
  STARRED_LABEL_SCROLL_DEFAULTS,
} from '../../src/components/ui/StarredLabel/starred-label-scroll';

vi.mock('gsap', () => {
  const gsap = {
    killTweensOf: vi.fn(),
    set: vi.fn(),
    to: vi.fn(),
  };
  return { gsap };
});

import { gsap } from 'gsap';

describe('resolveScrollPivot', () => {
  it('maps center and top presets (StarredLabel vs chaveiro)', () => {
    expect(resolveScrollPivot('center')).toBe('50% 50%');
    expect(resolveScrollPivot('top')).toBe('50% 0%');
    expect(resolveScrollPivot(undefined)).toBe('50% 50%');
  });

  it('passes through raw CSS transform-origin values', () => {
    expect(resolveScrollPivot('20% 40%')).toBe('20% 40%');
    expect(resolveScrollPivot('top center')).toBe('top center');
  });
});

describe('resolveStarredLabelScrollHost', () => {
  afterEach(() => {
    document.body.replaceChildren();
  });

  it('prefers #home-container when the label is on Home', () => {
    const home = document.createElement('div');
    home.id = 'home-container';
    const nestedObserver = document.createElement('div');
    nestedObserver.setAttribute('data-scroll-observer', '');
    const label = document.createElement('div');
    label.setAttribute('data-starred-label', '');
    nestedObserver.appendChild(label);
    home.appendChild(nestedObserver);
    document.body.appendChild(home);

    expect(resolveStarredLabelScrollHost(label)).toBe(home);
  });

  it('falls back to nearest data-scroll-observer outside Home', () => {
    const observer = document.createElement('div');
    observer.setAttribute('data-scroll-observer', '');
    const label = document.createElement('div');
    label.setAttribute('data-starred-label', '');
    observer.appendChild(label);
    document.body.appendChild(observer);

    expect(resolveStarredLabelScrollHost(label)).toBe(observer);
  });
});

describe('readScroll* data attributes', () => {
  it('reads angle, speed, pivot, and fade with defaults', () => {
    const el = document.createElement('div');
    expect(readScrollAngle(el)).toBe(STARRED_LABEL_SCROLL_DEFAULTS.angle);
    expect(readScrollSpeed(el)).toBe(STARRED_LABEL_SCROLL_DEFAULTS.speed);
    expect(readScrollPivot(el)).toBe('50% 50%');
    expect(readScrollTiltFade(el)).toBe(STARRED_LABEL_SCROLL_DEFAULTS.fade);
    expect(readScrollTiltInvert(el)).toBe(false);

    el.dataset.scrollRotationAngle = '12';
    el.dataset.scrollRotationSpeed = '0.6';
    el.dataset.scrollPivot = 'top';
    el.dataset.scrollTiltFade = '0.4';
    el.dataset.scrollTiltInvert = 'true';
    expect(readScrollAngle(el)).toBe(12);
    expect(readScrollSpeed(el)).toBe(0.6);
    expect(readScrollPivot(el)).toBe('50% 0%');
    expect(readScrollTiltFade(el)).toBe(0.4);
    expect(readScrollTiltInvert(el)).toBe(true);
  });

  it('clamps fade to 0–1', () => {
    const el = document.createElement('div');
    el.dataset.scrollTiltFade = '2';
    expect(readScrollTiltFade(el)).toBe(1);
    el.dataset.scrollTiltFade = '-0.5';
    expect(readScrollTiltFade(el)).toBe(0);
  });

  it('treats only data-scroll-tilt-invert="true" as inverted', () => {
    const el = document.createElement('div');
    expect(readScrollTiltInvert(el)).toBe(false);
    el.dataset.scrollTiltInvert = 'false';
    expect(readScrollTiltInvert(el)).toBe(false);
    el.dataset.scrollTiltInvert = '1';
    expect(readScrollTiltInvert(el)).toBe(false);
    el.dataset.scrollTiltInvert = 'true';
    expect(readScrollTiltInvert(el)).toBe(true);
  });
});

describe('bindStarredLabelScrollRotation', () => {
  let observer: HTMLElement;
  let label: HTMLElement;

  beforeEach(() => {
    vi.clearAllMocks();
    observer = document.createElement('div');
    observer.setAttribute('data-scroll-observer', '');
    label = document.createElement('div');
    label.setAttribute('data-starred-label', '');
    label.dataset.scrollRotationAngle = '8';
    label.dataset.scrollRotationSpeed = '0.45';
    label.dataset.scrollPivot = 'center';
    label.dataset.scrollTiltFade = '0.55';
    observer.appendChild(label);
    document.body.appendChild(observer);
  });

  afterEach(() => {
    observer.remove();
    document.getElementById('home-container')?.remove();
  });

  it('tweens to +angle on scroll-up and -angle on scroll-down from center', () => {
    const dispose = bindStarredLabelScrollRotation(label, {
      prefersReducedMotion: false,
    });

    observer.dispatchEvent(new CustomEvent(SCROLL_OBSERVER_EVENTS.up));
    expect(label.dataset.scrollTilt).toBe('up');
    expect(label.style.getPropertyValue('--starred-label-fade')).toBe('0.55');
    expect(gsap.to).toHaveBeenCalledWith(
      label,
      expect.objectContaining({
        rotation: 8,
        transformOrigin: '50% 50%',
        duration: 0.45,
        '--starred-label-tilt': 1,
      })
    );

    observer.dispatchEvent(new CustomEvent(SCROLL_OBSERVER_EVENTS.down));
    expect(label.dataset.scrollTilt).toBe('down');
    expect(gsap.to).toHaveBeenCalledWith(
      label,
      expect.objectContaining({
        rotation: -8,
        transformOrigin: '50% 50%',
        duration: 0.45,
        '--starred-label-tilt': 1,
      })
    );

    observer.dispatchEvent(new CustomEvent(SCROLL_OBSERVER_EVENTS.idle));
    expect(label.dataset.scrollTilt).toBe('idle');
    expect(gsap.to).toHaveBeenCalledWith(
      label,
      expect.objectContaining({
        rotation: 0,
        '--starred-label-tilt': 0,
      })
    );

    dispose();
  });

  it('attaches to #home-container when present and applies tilt on its events', () => {
    const home = document.createElement('div');
    home.id = 'home-container';
    home.appendChild(observer);
    document.body.appendChild(home);

    bindStarredLabelScrollRotation(label, { prefersReducedMotion: true });
    vi.clearAllMocks();

    home.dispatchEvent(new CustomEvent(SCROLL_OBSERVER_EVENTS.down));
    expect(label.dataset.scrollTilt).toBe('down');
    expect(gsap.set).toHaveBeenCalledWith(
      label,
      expect.objectContaining({
        rotation: -8,
        '--starred-label-tilt': 1,
      })
    );

    // Nested observer must not be the host — events there should not fire handlers.
    vi.clearAllMocks();
    observer.dispatchEvent(new CustomEvent(SCROLL_OBSERVER_EVENTS.up));
    expect(gsap.set).not.toHaveBeenCalled();
    expect(label.dataset.scrollTilt).toBe('down');
  });

  it('uses set instead of to when prefers-reduced-motion', () => {
    bindStarredLabelScrollRotation(label, { prefersReducedMotion: true });
    vi.clearAllMocks();

    observer.dispatchEvent(new CustomEvent(SCROLL_OBSERVER_EVENTS.up));
    expect(gsap.set).toHaveBeenCalledWith(
      label,
      expect.objectContaining({
        rotation: 8,
        transformOrigin: '50% 50%',
        '--starred-label-tilt': 1,
      })
    );
    expect(gsap.to).not.toHaveBeenCalled();
  });

  it('negates rotation when data-scroll-tilt-invert is true', () => {
    label.dataset.scrollTiltInvert = 'true';
    const dispose = bindStarredLabelScrollRotation(label, {
      prefersReducedMotion: false,
    });

    observer.dispatchEvent(new CustomEvent(SCROLL_OBSERVER_EVENTS.up));
    expect(label.dataset.scrollTilt).toBe('up');
    expect(gsap.to).toHaveBeenCalledWith(
      label,
      expect.objectContaining({
        rotation: -8,
        transformOrigin: '50% 50%',
        '--starred-label-tilt': 1,
      })
    );

    observer.dispatchEvent(new CustomEvent(SCROLL_OBSERVER_EVENTS.down));
    expect(label.dataset.scrollTilt).toBe('down');
    expect(gsap.to).toHaveBeenCalledWith(
      label,
      expect.objectContaining({
        rotation: 8,
        transformOrigin: '50% 50%',
        '--starred-label-tilt': 1,
      })
    );

    dispose();
  });

  it('keeps default signs when data-scroll-tilt-invert is false', () => {
    label.dataset.scrollTiltInvert = 'false';
    bindStarredLabelScrollRotation(label, { prefersReducedMotion: true });
    vi.clearAllMocks();

    observer.dispatchEvent(new CustomEvent(SCROLL_OBSERVER_EVENTS.up));
    expect(gsap.set).toHaveBeenCalledWith(
      label,
      expect.objectContaining({ rotation: 8 })
    );

    observer.dispatchEvent(new CustomEvent(SCROLL_OBSERVER_EVENTS.down));
    expect(gsap.set).toHaveBeenCalledWith(
      label,
      expect.objectContaining({ rotation: -8 })
    );
  });
});

describe('initStarredLabelScrollRotations', () => {
  afterEach(() => {
    document.body.replaceChildren();
  });

  it('binds all labels nested under scroll observers', () => {
    const wrap = document.createElement('div');
    wrap.innerHTML = `
      <div data-scroll-observer>
        <div data-starred-label data-scroll-pivot="center"></div>
      </div>
      <div data-scroll-observer>
        <div data-starred-label data-scroll-pivot="center"></div>
      </div>
      <div data-starred-label></div>
    `;
    document.body.appendChild(wrap);

    const dispose = initStarredLabelScrollRotations();
    const bound = wrap.querySelectorAll('[data-scroll-rotation-bound="true"]');
    expect(bound).toHaveLength(2);

    dispose();
    expect(wrap.querySelectorAll('[data-scroll-rotation-bound]')).toHaveLength(0);
  });

  it('binds Home labels via #home-container even with nested observers', () => {
    const home = document.createElement('div');
    home.id = 'home-container';
    home.innerHTML = `
      <div data-scroll-observer>
        <div data-starred-label></div>
      </div>
      <div data-scroll-observer>
        <div data-starred-label></div>
      </div>
    `;
    document.body.appendChild(home);

    const dispose = initStarredLabelScrollRotations();
    expect(home.querySelectorAll('[data-scroll-rotation-bound="true"]')).toHaveLength(2);
    dispose();
  });
});
