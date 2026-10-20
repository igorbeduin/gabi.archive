/**
 * Object paths of the media database (ADR 010).
 *
 * The bucket holds two kinds of objects: JSON documents under `catalogs/` and
 * binaries under the media prefixes. Every path here is relative to the bucket
 * root; `dbDocumentPath` returns paths relative to `catalogs/` because that is
 * what the public JSON base URL (`getManifestBaseUrl`) already points at.
 */

export const DB_PREFIX = 'catalogs';

export type CatalogName = 'archive' | 'branding' | 'trabalhos' | 'colagens' | 'music';
export type DirectoryCategory = 'branding' | 'trabalhos';

export const CATALOG_NAMES: readonly CatalogName[] = [
  'archive',
  'branding',
  'trabalhos',
  'colagens',
  'music',
];

/** Binary prefixes the database owns. Writes outside these are rejected. */
export const MEDIA_PREFIXES = [
  'archive/',
  'branding/',
  'colagens/',
  'hover/',
  'music/',
  'showcase/',
  'trabalhos/',
  'videos/',
] as const;

const CATALOG_FILE: Record<CatalogName, string> = {
  archive: 'archive.manifest.json',
  branding: 'branding.manifest.json',
  trabalhos: 'trabalhos.manifest.json',
  colagens: 'colagens.manifest.json',
  music: 'music.manifest.json',
};

/** Document paths relative to the `catalogs/` prefix. */
export const DB_DOCUMENT = {
  index: 'db.json',
  site: 'site.json',
  catalog: (name: CatalogName): string => CATALOG_FILE[name],
  showcase: (slug: string): string => `showcase/${slug}.json`,
} as const;

/** Turns a document path into a full bucket object key. */
export function dbObjectKey(documentPath: string): string {
  return `${DB_PREFIX}/${documentPath.replace(/^\/+/, '')}`;
}

export function isCatalogName(value: string): value is CatalogName {
  return CATALOG_NAMES.includes(value as CatalogName);
}

const WRITABLE_PREFIXES = [`${DB_PREFIX}/`, ...MEDIA_PREFIXES];

/**
 * Accepts only database object keys for writes.
 * Rejects path traversal, absolute paths, and keys outside the known prefixes.
 */
export function isSafeR2ObjectKey(key: string): boolean {
  if (!key || key.length > 512) {
    return false;
  }
  if (key.includes('..') || key.includes('\\') || key.startsWith('/') || key.includes('\0')) {
    return false;
  }
  return WRITABLE_PREFIXES.some((prefix) => key.startsWith(prefix));
}
