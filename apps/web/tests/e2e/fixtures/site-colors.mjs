// Cores do menu e das bandejas sob demanda (#748), servidas pelo `catalog-server.mjs` só enquanto o
// projeto `site-colors` do `playwright.config.ts` (em série, antes dos outros) as liga. Prova que o
// `site.json` muda as cores do site no mesmo build, sem deploy, em todos os pontos que usam a cor.

/** `GET` liga (`?on=1`) ou desliga (sem parâmetro) a troca. */
export const SITE_COLORS_PATH = '/__e2e/site-colors';

/**
 * Cores do teste, longe da paleta da #702 e entre si; as dos itens passam de 4,5:1 com a letra
 * `#1a1a1a` (o admin recusaria menos), e a da bandeja é escura de propósito: ela não leva letra.
 */
export const CUSTOM_SITE_COLORS = {
  about: '#a8d8ea',
  archive: '#f5e6a8',
  colagens: '#c8f0c0',
  branding: '#f0b8a0',
  trabalhos: '#b0c4f0',
  contato: '#e0e0a0',
  colagensTray: '#4a7fd0',
};

/** O `site.json` com as cores do teste. */
export function withSiteColors(site) {
  return { ...site, colors: CUSTOM_SITE_COLORS };
}
