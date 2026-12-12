/**
 * O 301 do Worker de redirecionamento (#682), separado do `index.ts` para que o módulo principal
 * do Worker exporte só o handler (no Workers, os exports nomeados do módulo principal são lidos
 * como entrypoints).
 */

import { SITE_PRODUCTION_ORIGIN } from '../../../packages/catalog/src/cloudflare-account';

/**
 * Origem do domínio novo, lida do módulo dos valores da conta (#680, ADR 020). Constante: nada da
 * requisição (host, cabeçalho, query) escolhe o destino.
 */
export const TARGET_ORIGIN = SITE_PRODUCTION_ORIGIN;

/**
 * Um navegador guarda um 301 sem `Cache-Control` por tempo indeterminado. Uma hora limita o
 * estrago de uma publicação errada e não atrapalha o Google, que segue o 301 de qualquer jeito.
 */
export const CACHE_CONTROL = 'max-age=3600';

/**
 * O `Location` do 301: a origem constante seguida do caminho e da query da requisição, como
 * chegaram (percent-encoding preservado). Concatenar, e não resolver com `new URL(caminho, origem)`,
 * é o que impede `//outro-host` de virar redirecionamento para outro domínio: o caminho sempre
 * começa com `/` e fica depois do host. A conferência do fim é defesa extra: se o resultado não
 * for do domínio novo, vai para a raiz dele.
 */
export function redirectLocation(requestUrl: string): string {
  const { pathname, search } = new URL(requestUrl);
  const location = `${TARGET_ORIGIN}${pathname}${search}`;
  return new URL(location).origin === TARGET_ORIGIN ? location : `${TARGET_ORIGIN}/`;
}

/**
 * A resposta a qualquer requisição: 301, sem corpo, para o domínio novo. Se a requisição já chegou
 * ao domínio novo, este Worker foi publicado no lugar errado (a conta nova, no Worker do site): o
 * 301 seria um laço guardado no cache dos navegadores, então a resposta é um 500 sem cache.
 */
export function redirectResponse(request: Request): Response {
  if (new URL(request.url).host === new URL(TARGET_ORIGIN).host) {
    return new Response('Worker de 301 publicado no domínio novo (#682).', {
      status: 500,
      headers: { 'Cache-Control': 'no-store' },
    });
  }
  return new Response(null, {
    status: 301,
    headers: { Location: redirectLocation(request.url), 'Cache-Control': CACHE_CONTROL },
  });
}
