/**
 * Enquadramento das mídias do Showcase (#391): cada mídia cobre a tela inteira (`cover`) quando
 * isso corta no máximo `SHOWCASE_COVER_MAX_CROP` dela; senão fica contida (`contain`), inteira e
 * centralizada, sobre a própria mídia desfocada (#528).
 */

export type ShowcaseFit = 'cover' | 'contain';

export interface Size {
  width: number;
  height: number;
}

/**
 * Fração máxima da mídia que pode ficar fora da tela para ela cobrir a tela (0,15 = 15%). O dono
 * escolheu 10% em 12/11/2026 e subiu para 15% em 18/11/2026 (#528): numa tela 1920×950, a mídia
 * 16:9 (corte ~12%) cobre e a 16:10 (~21%) fica contida, sobre a própria mídia desfocada
 * (`lib/showcase-backdrop.ts`). Ajustável: mudar só esta linha basta.
 */
export const SHOWCASE_COVER_MAX_CROP = 0.15;

function aspect({ width, height }: Size): number | null {
  if (!(width > 0 && height > 0) || !Number.isFinite(width) || !Number.isFinite(height)) {
    return null;
  }
  return width / height;
}

/**
 * Fração da mídia que ficaria fora da caixa, no eixo cortado, se ela cobrisse a caixa:
 * `1 − min(a_m, a_t) / max(a_m, a_t)`. `null` quando falta alguma dimensão.
 */
export function showcaseCoverCrop(media: Size, box: Size): number | null {
  const mediaAspect = aspect(media);
  const boxAspect = aspect(box);
  if (mediaAspect === null || boxAspect === null) {
    return null;
  }
  return 1 - Math.min(mediaAspect, boxAspect) / Math.max(mediaAspect, boxAspect);
}

/** `cover` quando o corte cabe no limite (igual ao limite conta); senão, ou sem medida, `contain`. */
export function showcaseMediaFit(
  media: Size,
  box: Size,
  maxCrop: number = SHOWCASE_COVER_MAX_CROP
): ShowcaseFit {
  const crop = showcaseCoverCrop(media, box);
  // A tolerância absorve o erro de ponto flutuante quando o corte é exatamente o limite.
  return crop !== null && crop <= maxCrop + 1e-9 ? 'cover' : 'contain';
}
