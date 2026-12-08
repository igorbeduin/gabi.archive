/**
 * Vão entre os itens do menu da Home, em rem (`--nav-gap`): 70 px de desenho, os "uns 70 px" do
 * Figma "TELA INICIAL" em 1920 × 1080 que o dono pediu (#769), o mesmo entre todos os itens (#709).
 * Medido no PNG do Figma em 1920 × 1080 como o `home-nav-spacing.spec.ts` mede (da tinta das letras
 * de um item à do vizinho; no empilhado, as duas linhas juntas): 86, 82, 59 e 63 px, média 72,5,
 * com os 5 itens do Figma (sem Colagens). Fonte única do
 * `itemGap` do HomeNav e do gap padrão do `COLLAGE_NAV_CONFIG`. Módulo sem imports: o editor da
 * colagem (cliente) o importa sem puxar o i18n.
 */
export const HOME_NAV_GAP_REM = 4.375;
