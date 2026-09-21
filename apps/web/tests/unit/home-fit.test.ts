import { afterEach, describe, expect, it } from 'vitest';
import {
  computeHomeFitScale,
  HOME_FIT_DESIGN_HEIGHT,
  HOME_FIT_DESIGN_WIDTH,
  HOME_FIT_PADDING_PX,
  measureHomeDesignSize,
  viewportPxToLayoutPx,
} from '../../src/lib/home-fit';

describe('home fit scale', () => {
  afterEach(() => {
    document.body.replaceChildren();
  });

  it('uses the authored artboard (stage + hint + nav + gaps)', () => {
    expect(HOME_FIT_DESIGN_WIDTH).toBe(1280);
    expect(HOME_FIT_DESIGN_HEIGHT).toBe(860);
  });

  it('keeps scale 1 on a tall Full HD viewport', () => {
    expect(computeHomeFitScale({ width: 1920, height: 1080 })).toBe(1);
  });

  it('scales down so a 1280×720 laptop can show the nav', () => {
    const scale = computeHomeFitScale({ width: 1280, height: 720 });
    expect(scale).toBeLessThan(1);
    expect(scale).toBeGreaterThan(0.7);
    expect(HOME_FIT_DESIGN_HEIGHT * scale + HOME_FIT_PADDING_PX * 2).toBeLessThanOrEqual(720 + 0.5);
    expect(HOME_FIT_DESIGN_WIDTH * scale + HOME_FIT_PADDING_PX * 2).toBeLessThanOrEqual(1280 + 0.5);
  });

  it('is limited by the narrower axis', () => {
    const tallNarrow = computeHomeFitScale({ width: 800, height: 1200 });
    const wideShort = computeHomeFitScale({ width: 1600, height: 500 });
    expect(tallNarrow).toBeCloseTo((800 - HOME_FIT_PADDING_PX * 2) / 1280, 3);
    expect(wideShort).toBeCloseTo((500 - HOME_FIT_PADDING_PX * 2) / 860, 3);
  });

  it('falls back to authored sizes when sections have not laid out yet', () => {
    const shell = document.createElement('div');
    const stage = document.createElement('section');
    stage.dataset.homeSection = 'stage';
    const hint = document.createElement('section');
    hint.dataset.homeSection = 'hint';
    const nav = document.createElement('section');
    nav.dataset.homeSection = 'nav';
    shell.append(stage, hint, nav);
    document.body.append(shell);

    expect(measureHomeDesignSize(shell)).toEqual({
      width: HOME_FIT_DESIGN_WIDTH,
      height: HOME_FIT_DESIGN_HEIGHT,
    });
  });

  it('includes positive section translateY in the design height', () => {
    const shell = document.createElement('div');
    const stage = document.createElement('section');
    stage.dataset.homeSection = 'stage';
    Object.defineProperty(stage, 'offsetHeight', { configurable: true, value: 640 });
    Object.defineProperty(stage, 'offsetWidth', { configurable: true, value: 1280 });
    const hint = document.createElement('section');
    hint.dataset.homeSection = 'hint';
    Object.defineProperty(hint, 'offsetHeight', { configurable: true, value: 56 });
    const nav = document.createElement('section');
    nav.dataset.homeSection = 'nav';
    nav.style.setProperty('--home-section-y', '40px');
    Object.defineProperty(nav, 'offsetHeight', { configurable: true, value: 140 });
    shell.append(stage, hint, nav);
    document.body.append(shell);

    expect(measureHomeDesignSize(shell).height).toBe(HOME_FIT_DESIGN_HEIGHT + 40);
  });

  it('converts viewport deltas back to layout pixels', () => {
    const shell = document.createElement('div');
    shell.dataset.homeSections = '';
    document.body.append(shell);
    expect(viewportPxToLayoutPx(shell, 80)).toBe(80);
    shell.remove();
  });
});
