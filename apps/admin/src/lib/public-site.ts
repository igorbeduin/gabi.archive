export function publicSiteOrigin(): string {
  const raw =
    typeof import.meta !== 'undefined' && import.meta.env
      ? import.meta.env.PUBLIC_SITE_ORIGIN
      : undefined;
  return (raw || '').replace(/\/+$/, '');
}

export function publicHref(path: string): string {
  const origin = publicSiteOrigin();
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return origin ? `${origin}${normalized}` : normalized;
}
