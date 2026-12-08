// Brilhinhos sob demanda (#770), servidos pelo `catalog-server.mjs` só enquanto o projeto
// `site-sparkles` do `playwright.config.ts` (em série, antes dos outros) os liga. Prova que o
// `site.json` muda a cor e o tamanho do rastro no mesmo build, sem deploy, e que um valor fora da
// regra cai no padrão sem quebrar a página.

/** `GET` liga a configuração do teste (`?on=1`), a inválida (`?on=invalid`) ou volta ao fixture. */
export const SITE_SPARKLES_PATH = '/__e2e/site-sparkles';

/** Configuração do teste: uma cor longe do rosa, estrelas grandes e sem mistura. */
export const CUSTOM_SPARKLES = {
  colors: ['#4a7fd0'],
  gradient: false,
  radius: 8,
  mix: false,
  mixEvery: 4,
  mixScale: 2.5,
};

/** Fora da regra (raio 50): o site lê o documento, descarta o campo e usa o rosa misturado. */
export const INVALID_SPARKLES = { ...CUSTOM_SPARKLES, radius: 50 };

/** O `site.json` com a configuração da vez (`'on'` ou `'invalid'`). */
export function withSiteSparkles(site, mode) {
  return { ...site, sparkles: mode === 'invalid' ? INVALID_SPARKLES : CUSTOM_SPARKLES };
}
