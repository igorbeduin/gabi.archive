/**
 * Flor do menu na cor do menu da página (#708): sempre preenchida, sem borda, com a letra preta,
 * na cor do halo do `NavDrawer` daquela página (#628). Branca no fundo do About, a cor do About em
 * todas as outras (fundo claro, preto puro do Contato e quase-preto da 404). Substitui as flores só
 * de contorno da #355 e da #627.
 *
 * Desde a #748 a imagem é uma só, a flor branca (`flor-menu-tinta-*`, o `flor-menu.png` recolorido
 * para `#ffffff`; receita no `HOME-PERF.md`), e a cor vem do CSS: um filtro SVG do `NavMenu` a
 * multiplica pela cor do halo do menu (`$nav-drawer-halo-pink`, a cor do About, ou
 * `$nav-drawer-halo-white` no fundo do About). Assim a flor segue a cor do About do `site.json` sem
 * deploy, e a troca de rota (o `NavMenu` é `transition:persist`) muda a cor sem trocar de arquivo
 * nem rodar script. As WebP de cada cor da #702 e da #708 saíram (ficam no histórico do git); o
 * `flor-menu.png` rosa continua a fonte.
 */

/** A flor branca: WebP de 120 e 240 px, o ícone em 1x e 2x (#546). */
export const FLOWER_IMAGE = {
  src: '/images/flor-menu-tinta-120.webp',
  srcset: '/images/flor-menu-tinta-120.webp 120w, /images/flor-menu-tinta-240.webp 240w',
} as const;
