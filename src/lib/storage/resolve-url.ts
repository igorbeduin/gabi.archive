/**
 * Resolve a storage key to a public URL.
 * - Absolute http(s) keys pass through.
 * - With `baseUrl` / `PUBLIC_MEDIA_BASE_URL`: `${base}/${key}`.
 * - Default simulation: `/images/${key}` (site-relative CDN mirror under public/images).
 */
export function resolveMediaUrl(
  key: string,
  baseUrl: string | undefined = typeof import.meta !== 'undefined'
    ? import.meta.env?.PUBLIC_MEDIA_BASE_URL
    : undefined
): string {
  const trimmed = key.trim();
  if (!trimmed) {
    throw new Error('resolveMediaUrl: empty key');
  }
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  const normalized = trimmed.replace(/^\/+/, '');
  const base = baseUrl?.replace(/\/+$/, '');
  if (base) {
    return `${base}/${normalized}`;
  }
  return `/images/${normalized}`;
}
