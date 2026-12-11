/**
 * O 301 do Worker de redirecionamento (#682), separado do `index.ts` para que o módulo principal
 * do Worker exporte só o handler (no Workers, os exports nomeados do módulo principal são lidos
 * como entrypoints).
 */

/**
 * Origem do domínio novo. Constante: nada da requisição (host, cabeçalho, query) escolhe o
 * destino.
 */
export const TARGET_ORIGIN = 'https://s2gabbriela.com';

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

/** A resposta a qualquer requisição: 301, sem corpo, para o domínio novo. */
export function redirectResponse(request: Request): Response {
  return new Response(null, {
    status: 301,
    headers: { Location: redirectLocation(request.url), 'Cache-Control': CACHE_CONTROL },
  });
}
