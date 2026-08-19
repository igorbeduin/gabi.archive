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
  const cleanKey = normalized.startsWith('images/') ? normalized.slice(7) : normalized;
  const envBase =
    typeof import.meta !== 'undefined' ? import.meta.env?.PUBLIC_MEDIA_BASE_URL : undefined;

  if (baseUrl !== undefined) {
    const base = baseUrl.replace(/\/+$/, '');
    return base ? `${base}/${cleanKey}` : `/images/${cleanKey}`;
  }

  // Remote assets: archive, hover, showcase, branding, trabalhos, videos
  if (
    cleanKey.startsWith('archive/') ||
    cleanKey.startsWith('hover/') ||
    cleanKey.startsWith('showcase/') ||
    cleanKey.startsWith('branding/') ||
    cleanKey.startsWith('trabalhos/') ||
    cleanKey.startsWith('videos/')
  ) {
    const base = (envBase || DEFAULT_R2_MEDIA_BASE).replace(/\/+$/, '');
    return `${base}/${cleanKey}`;
  }

  if (envBase) {
    const base = envBase.replace(/\/+$/, '');
    return `${base}/${cleanKey}`;
  }

  return `/images/${cleanKey}`;
}
