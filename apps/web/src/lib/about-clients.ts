/**
 * Colunas da lista de Clientes do `/about` no quadro do Figma (desktop, #359).
 *
 * No desktop o painel reproduz o quadro de 1920 × 1080 em escala e não rola (#353). A lista começa
 * em y 205 e cada cliente ocupa uma linha de 34 px, como no Figma (#773); com a Archivo Narrow
 * (#351), o texto do rodapé começa em y ≈ 1015 (medido no E2E). Com ~24 px de folga, a lista pode ir
 * até y ≈ 991, o que dá 23 linhas: (991 − 205) / 34 ≈ 23,1. Acima disso, a lista passa a duas colunas
 * (decisão do dono na #359), que é o que a classe `about-panel__clients--two-columns` liga no CSS.
 * O `about-figma-layout.spec.ts` prova os dois lados: N cabem em uma coluna e N+1 não caberiam.
 *
 * N é fixo de propósito: muda só se o quadro do Figma (posições, tamanhos ou fonte) mudar.
 */
export const CLIENTS_ONE_COLUMN_MAX = 23;

/**
 * Máximo de clientes, o que cabe em duas colunas acima do rodapé (#596). Vem do `@gabi/catalog`
 * porque o admin também o usa: desliga o "Adicionar cliente" e recusa o save acima dele. O
 * `about-figma-layout.spec.ts` prova que esse número cabe em duas colunas e o seguinte não.
 */
export { ABOUT_CLIENTS_MAX } from '@gabi/catalog';

/** Número de colunas da lista de Clientes para `count` clientes. */
export function clientColumns(count: number): 1 | 2 {
  return count > CLIENTS_ONE_COLUMN_MAX ? 2 : 1;
}
