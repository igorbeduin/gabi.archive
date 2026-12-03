/**
 * Variante da flor do menu por fundo de página (#355, tela `ICONES MENU` do
 * Figma): rosa preenchida no fundo claro, contorno preto no rosa do About,
 * contorno branco no fundo quase-preto da 404 e contorno rosa no preto puro do
 * Contato (página 16 do portfólio, #627). Usada no SSR do `NavMenu` e na
 * ressincronização dele a cada `astro:after-swap` e `astro:page-load` (`transition:persist`).
 */
export const FLOWER_VARIANT_CLASSES = [
  'nav-trigger--outline-dark',
  'nav-trigger--outline-light',
  'nav-trigger--outline-pink',
] as const;

export type FlowerVariantClass = (typeof FLOWER_VARIANT_CLASSES)[number];

/** Classe da variante para o `bgColor` da página; `null` = flor rosa preenchida. */
export function flowerVariantClass(bgColor: string | undefined): FlowerVariantClass | null {
  if (bgColor === 'pink') {
    return 'nav-trigger--outline-dark';
  }
  if (bgColor === 'dark') {
    return 'nav-trigger--outline-light';
  }
  if (bgColor === 'black') {
    return 'nav-trigger--outline-pink';
  }
  return null;
}
