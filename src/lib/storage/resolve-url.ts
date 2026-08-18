const DEFAULT_R2_MEDIA_BASE = 'https://pub-6921d3c03c0a4b3ba78f8d782cb25163.r2.dev';

/**
 * Resolve a storage key to a public URL.
 * - Absolute http(s) keys pass through.
 * - With `baseUrl` / `PUBLIC_MEDIA_BASE_URL`: `${base}/${key}`.
 * - Default: Cloudflare R2 public bucket URL (fallback to `/images/${key}` if baseUrl is explicitly empty).
 */
export function resolveMediaUrl(key: string, baseUrl?: string): string {
  const trimmed = key.trim();
  if (!trimmed) {
    throw new Error('resolveMediaUrl: empty key');
  }
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  const normalized = trimmed.replace(/^\/+/, '');
  const envBase =
    typeof import.meta !== 'undefined' ? import.meta.env?.PUBLIC_MEDIA_BASE_URL : undefined;
  const effectiveBase = baseUrl !== undefined ? baseUrl : envBase || DEFAULT_R2_MEDIA_BASE;

  const base = effectiveBase?.replace(/\/+$/, '');
  if (base) {
    return `${base}/${normalized}`;
  }
  return `/images/${normalized}`;
}
