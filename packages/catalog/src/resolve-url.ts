export const DEFAULT_R2_MEDIA_BASE = 'https://pub-6921d3c03c0a4b3ba78f8d782cb25163.r2.dev';

/**
 * Gets the active media base URL.
 * Defaults to DEFAULT_R2_MEDIA_BASE when PUBLIC_MEDIA_BASE_URL is not set.
 */
export function getMediaBaseUrl(): string {
  const envBase =
    typeof import.meta !== 'undefined' && import.meta.env
      ? import.meta.env.PUBLIC_MEDIA_BASE_URL
      : typeof process !== 'undefined' && process.env
        ? process.env.PUBLIC_MEDIA_BASE_URL
        : undefined;

  return (envBase || DEFAULT_R2_MEDIA_BASE).replace(/\/+$/, '');
}

/**
 * Returns whether R2/remote storage is active (true by default).
 */
export function isR2Active(): boolean {
  const base = getMediaBaseUrl();
  return Boolean(base);
}

/**
 * Public JSON prefix for catalog manifests (`archive.manifest.json`, etc.).
 * Override with PUBLIC_MEDIA_MANIFEST_BASE; otherwise `{mediaBase}/catalogs`.
 */
export function getManifestBaseUrl(): string {
  const envBase =
    typeof import.meta !== 'undefined' && import.meta.env
      ? import.meta.env.PUBLIC_MEDIA_MANIFEST_BASE
      : typeof process !== 'undefined' && process.env
        ? process.env.PUBLIC_MEDIA_MANIFEST_BASE
        : undefined;

  if (envBase?.trim()) {
    return envBase.replace(/\/+$/, '');
  }

  return `${getMediaBaseUrl()}/catalogs`;
}

/**
 * Resolve a storage key to a public URL.
 * - Absolute http(s) keys pass through.
 * - With `baseUrl`: `${base}/${key}` (falls back to `/images/${key}` if baseUrl is explicitly empty string).
 * - Default: Cloudflare R2 public bucket URL (from `getMediaBaseUrl()`).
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

  if (baseUrl !== undefined) {
    const base = baseUrl.replace(/\/+$/, '');
    return base ? `${base}/${cleanKey}` : `/images/${cleanKey}`;
  }

  const base = getMediaBaseUrl();
  return `${base}/${cleanKey}`;
}

/** Resolve an image key to a loadable URL, appending `ext` when the key is a stem. */
export function resolveMediaImageUrl(key: string, ext?: string): string {
  const base = resolveMediaUrl(key);
  return /\.[a-z0-9]{2,5}$/i.test(base) ? base : `${base}.${ext ?? 'jpg'}`;
}
