import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  contrastRatio,
  DEFAULT_SITE_COLORS,
  hexContrast,
  lowContrastSiteColor,
  parseSiteConfig,
  relativeLuminance,
  SITE_COLOR_INK,
  SITE_COLOR_KEYS,
  SITE_COLOR_MIN_CONTRAST,
  type SiteConfig,
  siteColorContrast,
} from '../src/index';

/**
 * #748 — cores do menu da Home e das bandejas do /colagens no `site.json` (campo `colors`),
 * editáveis no admin e lidas pelo site em tempo de execução. O schema só aceita hex de 6 algarismos
 * (o valor vai para um `style`); o documento sem o campo continua válido e cai na paleta da #702.
 */

const DB = join(import.meta.dirname, '..', 'db');
const fixture = (): Record<string, unknown> =>
  JSON.parse(readFileSync(join(DB, 'site.json'), 'utf8'));
const withColors = (colors: unknown): SiteConfig => parseSiteConfig({ ...fixture(), colors });

describe('colors do site.json (#748)', () => {
  it('o documento de antes, sem as cores, continua válido e sem o campo', () => {
    const site = fixture();
    expect(site).not.toHaveProperty('colors');
    expect(parseSiteConfig(site).colors).toBeUndefined();
  });

  it('aceita hex de 6 algarismos em cada item e na bandeja, e cores parciais', () => {
    const all = Object.fromEntries(SITE_COLOR_KEYS.map((key) => [key, '#A8D8EA']));
    expect(withColors({ ...all, colagensTray: '#4a7fd0' }).colors).toEqual({
      ...all,
      colagensTray: '#4a7fd0',
    });
    expect(withColors({ about: '#ffc6f7' }).colors).toEqual({ about: '#ffc6f7' });
    expect(withColors({}).colors).toEqual({});
  });

  it('recusa o que não é hex de 6 algarismos, inclusive injeção de CSS', () => {
    for (const bad of [
      'pink',
      '#fff',
      'ffc6f7',
      '#ffc6f7ff',
      '#ggc6f7',
      'rgb(255, 198, 247)',
      '#ffc6f7;background:url(x)',
      ' #ffc6f7',
      '',
      7,
      null,
    ]) {
      expect(() => withColors({ about: bad }), String(bad)).toThrow();
      expect(() => withColors({ colagensTray: bad }), String(bad)).toThrow();
    }
    expect(() => withColors('#ffc6f7')).toThrow();
  });

  it('descarta chave que não conhece, como o resto do documento', () => {
    expect(withColors({ about: '#ffc6f7', menu: '#000000' }).colors).toEqual({ about: '#ffc6f7' });
  });
});

describe('contraste das cores do menu (#748)', () => {
  it('a conta é a do WCAG 2: preto e branco dão 21:1', () => {
    expect(relativeLuminance(0, 0, 0)).toBe(0);
    expect(relativeLuminance(255, 255, 255)).toBeCloseTo(1, 5);
    expect(contrastRatio(1, 0)).toBeCloseTo(21, 5);
    expect(hexContrast('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(SITE_COLOR_INK).toBe('#1a1a1a');
  });

  it('a paleta padrão (#702) passa de 4,5:1 com a letra; o roxinho é o mais justo', () => {
    const ratios = SITE_COLOR_KEYS.map((key) => siteColorContrast(DEFAULT_SITE_COLORS[key]));
    expect(Math.min(...ratios)).toBeGreaterThanOrEqual(SITE_COLOR_MIN_CONTRAST);
    expect(siteColorContrast(DEFAULT_SITE_COLORS.branding)).toBeCloseTo(6.21, 2);
    expect(lowContrastSiteColor(DEFAULT_SITE_COLORS)).toBeNull();
  });

  it('acusa o primeiro item abaixo de 4,5:1 ou fora do formato; a bandeja não conta', () => {
    expect(lowContrastSiteColor(undefined)).toBeNull();
    expect(lowContrastSiteColor({ archive: '#6e6e6e' })).toBe('archive'); // 3,41:1
    expect(lowContrastSiteColor({ about: '#a8d8ea', contato: '#777777' })).toBe('contato');
    expect(lowContrastSiteColor({ branding: 'pink' })).toBe('branding');
    expect(lowContrastSiteColor({ colagensTray: '#1a1a1a' })).toBeNull();
  });
});
