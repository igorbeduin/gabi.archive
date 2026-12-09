/**
 * Cor hex de 6 algarismos (#720), a única forma aceita: o site a põe numa variável CSS (`style`
 * inline), e um valor fora dela abriria injeção de CSS. Regex fechada, sem nome de cor, `rgb()`,
 * alfa nem forma curta.
 *
 * Módulo folha, sem zod (#561): o JS do cliente importa daqui (`@gabi/catalog/hex-color`), e o
 * `HexColorSchema` de `schemas.ts` usa a mesma regex.
 */
export const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;

export function isHexColor(value: unknown): value is string {
  return typeof value === 'string' && HEX_COLOR_PATTERN.test(value);
}
