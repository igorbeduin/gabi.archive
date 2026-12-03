/**
 * Cabeçalhos de segurança do HTML do site (#554). O `middleware.ts` é o único ponto que os põe, na
 * saída dele: página, 404, 503 e o redirect do idioma passam por lá. Os estáticos de `public/` e de
 * `/_astro` são servidos pela Cloudflare antes do Worker e não passam.
 *
 * - `nosniff`: o navegador não adivinha outro tipo para o documento.
 * - `frame-ancestors 'none'`: nenhuma página embute o site (clickjacking). Nada embute hoje: o
 *   admin abre o site por link, o iframe do Storybook carrega o próprio Storybook, e o iframe do
 *   `ClientRouter` só existe no `astro dev` com `client:only`, que o site não usa. Não é uma CSP
 *   completa: sem `script-src`, `img-src` etc., nada do que a página carrega muda. Uma CSP completa
 *   entra aqui, nesta mesma string.
 * - `strict-origin-when-cross-origin`: já é o padrão dos navegadores; fica explícito para não
 *   depender dele. Não troque por `no-referrer`, que manda `Origin: null` nos POST, e o `/api/rum`
 *   exige o `Origin` do site.
 */
export const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  'x-content-type-options': 'nosniff',
  'content-security-policy': "frame-ancestors 'none'",
  'referrer-policy': 'strict-origin-when-cross-origin',
};

/** Status de redirect com `Location` (o 304 não é um). */
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

/**
 * HTML ou redirect. O redirect entra porque o navegador aplica a `Referrer-Policy` dele ao pedido
 * seguinte. Fora: `/api/rum`, `robots.txt` e `sitemap.xml`, que não são documentos HTML e ficam como
 * estavam.
 */
function needsSecurityHeaders(response: Response): boolean {
  const type = response.headers.get('content-type') ?? '';
  return /^\s*text\/html\b/i.test(type) || REDIRECT_STATUSES.has(response.status);
}

/** Põe os cabeçalhos na própria resposta (`set`: uma segunda passada do middleware não duplica). */
export function withSecurityHeaders(response: Response): Response {
  if (needsSecurityHeaders(response)) {
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
      response.headers.set(name, value);
    }
  }
  return response;
}
