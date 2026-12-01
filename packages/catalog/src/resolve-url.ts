import { R2_PUBLIC_ORIGIN } from './cloudflare-account.ts';

export const DEFAULT_R2_MEDIA_BASE: string = R2_PUBLIC_ORIGIN;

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
 * Resolve a storage key to a public URL. Content media lives only in R2
 * (#48): there is no site-relative `/images/` fallback.
 * - Absolute http(s) keys pass through.
 * - With a non-empty `baseUrl`: `${base}/${key}`.
 * - Otherwise: the public R2 bucket (`getMediaBaseUrl()`).
 */
export function resolveMediaUrl(key: string, baseUrl?: string): string {
  const trimmed = key.trim();
  if (!trimmed) {
    throw new Error('resolveMediaUrl: empty key');
  }
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  const cleanKey = trimmed.replace(/^\/+/, '');
  const base = (baseUrl?.trim() || getMediaBaseUrl()).replace(/\/+$/, '');
  return `${base}/${cleanKey}`;
}

/** Resolve an image key to a loadable URL, appending `ext` when the key is a stem. */
export function resolveMediaImageUrl(key: string, ext?: string): string {
  const base = resolveMediaUrl(key);
  return /\.[a-z0-9]{2,5}$/i.test(base) ? base : `${base}.${ext ?? 'jpg'}`;
}
