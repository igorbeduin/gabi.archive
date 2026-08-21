import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SCROLL_OBSERVER_EVENTS } from '../../src/components/ui/ScrollObserver/scroll-observer';
import {
  bindStarredLabelScrollRotation,
  initStarredLabelScrollRotations,
  readScrollAngle,
  readScrollPivot,
  readScrollSpeed,
  readScrollTiltDesaturate,
  resolveScrollPivot,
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

describe('readScroll* data attributes', () => {
  it('reads angle, speed, pivot, and desaturate with defaults', () => {
    const el = document.createElement('div');
    expect(readScrollAngle(el)).toBe(STARRED_LABEL_SCROLL_DEFAULTS.angle);
    expect(readScrollSpeed(el)).toBe(STARRED_LABEL_SCROLL_DEFAULTS.speed);
    expect(readScrollPivot(el)).toBe('50% 50%');
    expect(readScrollTiltDesaturate(el)).toBe(STARRED_LABEL_SCROLL_DEFAULTS.desaturate);

    el.dataset.scrollRotationAngle = '12';
    el.dataset.scrollRotationSpeed = '0.6';
    el.dataset.scrollPivot = 'top';
    el.dataset.scrollTiltDesaturate = '0.4';
    expect(readScrollAngle(el)).toBe(12);
    expect(readScrollSpeed(el)).toBe(0.6);
    expect(readScrollPivot(el)).toBe('50% 0%');
    expect(readScrollTiltDesaturate(el)).toBe(0.4);
  });

  it('clamps desaturate to 0–1', () => {
    const el = document.createElement('div');
    el.dataset.scrollTiltDesaturate = '2';
    expect(readScrollTiltDesaturate(el)).toBe(1);
    el.dataset.scrollTiltDesaturate = '-0.5';
    expect(readScrollTiltDesaturate(el)).toBe(0);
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
    label.dataset.scrollTiltDesaturate = '0.72';
    observer.appendChild(label);
    document.body.appendChild(observer);
  });

  afterEach(() => {
    observer.remove();
  });

  it('tweens to +angle on scroll-up and -angle on scroll-down from center', () => {
    const dispose = bindStarredLabelScrollRotation(label, {
      prefersReducedMotion: false,
    });

    observer.dispatchEvent(new CustomEvent(SCROLL_OBSERVER_EVENTS.up));
    expect(label.dataset.scrollTilt).toBe('up');
    expect(label.style.getPropertyValue('--starred-label-desaturate')).toBe('0.72');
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
});
