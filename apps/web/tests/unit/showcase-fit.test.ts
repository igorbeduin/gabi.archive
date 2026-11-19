import { describe, expect, it } from 'vitest';
import {
  SHOWCASE_COVER_MAX_CROP,
  showcaseCoverCrop,
  showcaseMediaFit,
} from '../../src/lib/showcase-fit';

const FULL_HD = { width: 1920, height: 1080 };
const LAPTOP = { width: 1280, height: 657 };
const PHONE = { width: 390, height: 844 };
/** Desktop maximizado da medição da #528 (1920×950 úteis). */
const DESKTOP_950 = { width: 1920, height: 950 };

describe('showcaseMediaFit (#391)', () => {
  it('o limite padrão é 15% (decisão do dono de 18/11/2026, #528)', () => {
    expect(SHOWCASE_COVER_MAX_CROP).toBe(0.15);
  });

  it('numa tela 1920×950, 16:9 (corte ~12%) cobre e 16:10 (corte ~21%) fica contida (#528)', () => {
    expect(showcaseCoverCrop({ width: 1920, height: 1080 }, DESKTOP_950)).toBeCloseTo(0.12, 2);
    expect(showcaseCoverCrop({ width: 1920, height: 1200 }, DESKTOP_950)).toBeCloseTo(0.208, 3);
    expect(showcaseMediaFit({ width: 1920, height: 1080 }, DESKTOP_950)).toBe('cover');
    expect(showcaseMediaFit({ width: 1920, height: 1200 }, DESKTOP_950)).toBe('contain');
  });

  // Tabela da issue, com o mirror do fixture (`packages/catalog/db/showcase/`).
  const cases = [
    {
      name: 'langart 1920×1080',
      media: { width: 1920, height: 1080 },
      fullHd: 'cover',
      laptop: 'cover',
    },
    {
      name: 'leticia 02 1920×1098',
      media: { width: 1920, height: 1098 },
      fullHd: 'cover',
      laptop: 'cover',
    },
    {
      name: 'leticia 03 1920×1102',
      media: { width: 1920, height: 1102 },
      fullHd: 'cover',
      laptop: 'cover',
    },
    {
      name: 'a-leste 843×578',
      media: { width: 843, height: 578 },
      fullHd: 'contain',
      laptop: 'contain',
    },
    {
      name: 'fylhas 843×628',
      media: { width: 843, height: 628 },
      fullHd: 'contain',
      laptop: 'contain',
    },
    {
      name: 'catarine 843×843',
      media: { width: 843, height: 843 },
      fullHd: 'contain',
      laptop: 'contain',
    },
  ] as const;

  for (const { name, media, fullHd, laptop } of cases) {
    it(`${name}: ${fullHd} em 1920×1080, ${laptop} em 1280×657`, () => {
      expect(showcaseMediaFit(media, FULL_HD)).toBe(fullHd);
      expect(showcaseMediaFit(media, LAPTOP)).toBe(laptop);
    });
  }

  it('mede o corte como na tabela da issue', () => {
    expect(showcaseCoverCrop({ width: 1920, height: 1080 }, LAPTOP)).toBeCloseTo(0.0875, 3);
    expect(showcaseCoverCrop({ width: 1920, height: 1098 }, LAPTOP)).toBeCloseTo(0.1025, 3);
    expect(showcaseCoverCrop({ width: 843, height: 843 }, FULL_HD)).toBeCloseTo(0.4375, 4);
  });

  it('corte exatamente no limite conta como cover', () => {
    // 1 − 0,85 / 1 = 0,15: proporção 0,85 numa caixa quadrada.
    expect(showcaseMediaFit({ width: 850, height: 1000 }, { width: 1000, height: 1000 })).toBe(
      'cover'
    );
    expect(showcaseMediaFit({ width: 849, height: 1000 }, { width: 1000, height: 1000 })).toBe(
      'contain'
    );
  });

  it('retrato numa tela larga e paisagem numa tela de celular ficam contidos', () => {
    expect(showcaseMediaFit({ width: 1080, height: 1920 }, FULL_HD)).toBe('contain');
    expect(showcaseMediaFit({ width: 1920, height: 1080 }, PHONE)).toBe('contain');
    // Retrato perto da proporção do celular cobre.
    expect(showcaseMediaFit({ width: 400, height: 844 }, PHONE)).toBe('cover');
  });

  it('dimensão ausente ou zero fica contida', () => {
    expect(showcaseMediaFit({ width: 0, height: 1080 }, FULL_HD)).toBe('contain');
    expect(showcaseMediaFit({ width: 1920, height: 0 }, FULL_HD)).toBe('contain');
    expect(showcaseMediaFit({ width: Number.NaN, height: 1080 }, FULL_HD)).toBe('contain');
    expect(showcaseMediaFit({ width: 1920, height: 1080 }, { width: 0, height: 0 })).toBe(
      'contain'
    );
  });

  it('outro maxCrop muda o resultado', () => {
    const leticia02 = { width: 1920, height: 1098 };
    expect(showcaseMediaFit(leticia02, LAPTOP)).toBe('cover');
    expect(showcaseMediaFit(leticia02, LAPTOP, 0.1)).toBe('contain');
    expect(showcaseMediaFit({ width: 1920, height: 1080 }, LAPTOP, 0.05)).toBe('contain');
  });
});
