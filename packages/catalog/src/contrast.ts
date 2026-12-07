/**
 * Contraste do WCAG 2 (#748): a mesma conta no site (amostra de luminância do hover,
 * `apps/web/src/lib/hover-luminance.ts`, que reexporta daqui) e no admin (cores do menu, que
 * recusa o save abaixo de 4,5:1). Sem dependência de DOM: vale no navegador e na Function.
 */

/** Canal sRGB de 8 bits → luz linear (WCAG 2). */
export function srgbToLinear(channel: number): number {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(r: number, g: number, b: number): number {
  return 0.2126 * srgbToLinear(r) + 0.7152 * srgbToLinear(g) + 0.0722 * srgbToLinear(b);
}

export function contrastRatio(l1: number, l2: number): number {
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

/** Luminância de um hex de 6 algarismos já validado (`isHexColor`). */
export function hexLuminance(hex: string): number {
  return relativeLuminance(
    Number.parseInt(hex.slice(1, 3), 16),
    Number.parseInt(hex.slice(3, 5), 16),
    Number.parseInt(hex.slice(5, 7), 16)
  );
}

/** Razão de contraste entre dois hex de 6 algarismos já validados. */
export function hexContrast(a: string, b: string): number {
  return contrastRatio(hexLuminance(a), hexLuminance(b));
}
