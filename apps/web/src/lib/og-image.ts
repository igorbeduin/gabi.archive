/**
 * URL absoluta da imagem de OG (#183): `http(s)://…` fica como está; caminho do próprio site
 * (`/images/…`) resolve contra `Astro.site`; chave de storage (`showcase/…`) vai pelo CDN.
 * Um caminho do site nunca sai dele: `//host/…`, `/\host/…` e variantes com tab ou quebra de
 * linha (o parser de URL trata `\` como `/` e descarta esses caracteres) resolveriam para outro
 * host; aí fica só o caminho, resolvido contra `Astro.site`.
 */
export function resolveOgImage(
  raw: string,
  site: URL | string | undefined,
  resolveMedia: (key: string) => string
): string {
  if (/^https?:\/\//i.test(raw)) {
    return raw;
  }
  if (raw.startsWith('/')) {
    const url = new URL(raw, site);
    const own = new URL(site ?? '');
    if (url.origin === own.origin) {
      return url.toString();
    }
    // Atribuir o caminho a uma URL do site nunca troca o host (resolver de novo trocaria: o
    // `pathname` também pode começar com `//`).
    own.pathname = url.pathname;
    own.search = url.search;
    return own.toString();
  }
  return resolveMedia(raw);
}
