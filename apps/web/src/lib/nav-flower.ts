/**
 * Flor do menu na cor do menu da página (#708): sempre preenchida, sem borda, com a letra preta,
 * na cor do halo do `NavDrawer` daquela página (#628). Branca no rosa do About, rosa em todas as
 * outras (fundo claro, preto puro do Contato e quase-preto da 404). Substitui as flores só de
 * contorno da #355 e da #627. O desenho é um só: a branca é a rosa recolorida (`HOME-PERF.md`).
 * Usada no SSR do `NavMenu` e na ressincronização dele a cada `astro:after-swap` e
 * `astro:page-load` (`transition:persist`).
 */
export type FlowerFill = 'pink' | 'white';

/** A imagem de cada cor: WebP de 120 e 240 px, o ícone em 1x e 2x (#546). */
export const FLOWER_IMAGES: Readonly<Record<FlowerFill, { src: string; srcset: string }>> = {
  pink: {
    src: '/images/flor-menu-120.webp',
    srcset: '/images/flor-menu-120.webp 120w, /images/flor-menu-240.webp 240w',
  },
  white: {
    src: '/images/flor-menu-branca-120.webp',
    srcset: '/images/flor-menu-branca-120.webp 120w, /images/flor-menu-branca-240.webp 240w',
  },
};

/** Cor da flor para o `bgColor` da página: a do halo do menu (`NavDrawer.styles.scss`). */
export function flowerFill(bgColor: string | undefined): FlowerFill {
  return bgColor === 'pink' ? 'white' : 'pink';
}
