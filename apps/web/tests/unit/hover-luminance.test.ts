import { afterEach, describe, expect, it } from 'vitest';
import {
  averageRelativeLuminance,
  contrastRatio,
  coverSourceRect,
  DARK_TEXT_LUMINANCE,
  LIGHT_TEXT_LUMINANCE,
  prefersLightText,
  relativeLuminance,
  resetHoverLuminanceCache,
  resolveSampleRegion,
  sampleCoverLuminance,
} from '../../src/lib/hover-luminance';

describe('hover-luminance', () => {
  afterEach(() => {
    resetHoverLuminanceCache();
  });

  it('computes relative luminance of black near 0 and white near 1', () => {
    expect(relativeLuminance(0, 0, 0)).toBe(0);
    expect(relativeLuminance(255, 255, 255)).toBeCloseTo(1, 5);
  });

  it('picks light text on black and dark text on light gray / pink-ish samples', () => {
    expect(prefersLightText(0)).toBe(true);
    expect(prefersLightText(0.0004)).toBe(true);
    expect(prefersLightText(0.73)).toBe(false);
    expect(prefersLightText(0.83)).toBe(false);
  });

  it('prefers whichever text color has the higher contrast against the sample', () => {
    const blackBg = 0;
    expect(contrastRatio(blackBg, LIGHT_TEXT_LUMINANCE)).toBeGreaterThan(
      contrastRatio(blackBg, DARK_TEXT_LUMINANCE)
    );

    const lightBg = relativeLuminance(0xf2, 0xf2, 0xf2);
    expect(contrastRatio(lightBg, DARK_TEXT_LUMINANCE)).toBeGreaterThan(
      contrastRatio(lightBg, LIGHT_TEXT_LUMINANCE)
    );
  });

  it('averages ImageData-style RGBA buffers', () => {
    const black = new Uint8ClampedArray([0, 0, 0, 255, 0, 0, 0, 255]);
    const white = new Uint8ClampedArray([255, 255, 255, 255, 255, 255, 255, 255]);
    expect(averageRelativeLuminance(black)).toBe(0);
    expect(averageRelativeLuminance(white)).toBeCloseTo(1, 5);
  });

  it('maps a 1:1 cover (16:9 image on 16:9 view) so top-right stays top-right', () => {
    const rect = coverSourceRect(1920, 1080, 1920, 1080, 1800, 16, 96, 28);
    expect(rect.sx).toBeCloseTo(1800, 5);
    expect(rect.sy).toBeCloseTo(16, 5);
    expect(rect.sw).toBeCloseTo(96, 5);
    expect(rect.sh).toBeCloseTo(28, 5);
  });

  it('crops a square image on a wide viewport (cover) instead of using source top-right', () => {
    const rect = coverSourceRect(800, 800, 1600, 900, 1480, 10, 100, 40);
    expect(rect.sx).toBeGreaterThan(0);
    expect(rect.sy).toBeGreaterThan(0);
    expect(rect.sx + rect.sw).toBeLessThanOrEqual(800 + 1e-6);
    expect(rect.sy + rect.sh).toBeLessThanOrEqual(800 + 1e-6);
  });

  it('keeps the 1 px minimum inside a tiny image at the right edge (#757)', () => {
    // PNG 8×8 dos E2E em 1280×720: o alto-falante (x 1214 a 1262 com a folga) cai na última coluna.
    const rect = coverSourceRect(8, 8, 1280, 720, 1214, 18, 48, 42);
    expect(rect.sw).toBe(1);
    expect(rect.sx + rect.sw).toBeLessThanOrEqual(8);
    expect(rect.sy + rect.sh).toBeLessThanOrEqual(8);
  });

  it('falls back to a top-right viewport patch when the control rect is missing', () => {
    const region = resolveSampleRegion(1920, 1080, null);
    expect(region.x).toBeGreaterThan(1920 * 0.8);
    expect(region.y).toBe(0);
    expect(region.w).toBeGreaterThan(40);
    expect(region.h).toBeGreaterThan(24);
  });

  it('classifies a black top-right sample as needing light text (langart-shaped)', () => {
    const black = new Uint8ClampedArray(16 * 16 * 4);
    const luma = sampleCoverLuminance(
      { naturalWidth: 1920, naturalHeight: 1080 },
      {
        draw: () => black,
      },
      {
        viewWidth: 1920,
        viewHeight: 1080,
        region: { x: 1800, y: 16, width: 80, height: 24 },
      }
    );
    expect(luma).toBe(0);
    expect(prefersLightText(luma)).toBe(true);
  });
});
