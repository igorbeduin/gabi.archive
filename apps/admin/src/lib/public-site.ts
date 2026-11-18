/**
 * Links para o site público ("Ver site", "Ver no site"): sempre a partir do `PUBLIC_SITE_ORIGIN`
 * do build, nunca de um host fixo (#517). No admin beta o build passa o site beta; na promoção, o
 * de produção.
 */
export function publicSiteOrigin(): string {
  const raw =
    typeof import.meta !== 'undefined' && import.meta.env
      ? import.meta.env.PUBLIC_SITE_ORIGIN
      : undefined;
  return (raw || '').replace(/\/+$/, '');
}

export function publicHref(path: string): string {
  return publicHrefFrom(publicSiteOrigin(), path);
}

/** Link do site para `path` a partir de uma origem já lida (no cliente, `body[data-public-origin]`). */
export function publicHrefFrom(origin: string, path: string): string {
  const base = origin.replace(/\/+$/, '');
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return base ? `${base}${normalized}` : normalized;
}
