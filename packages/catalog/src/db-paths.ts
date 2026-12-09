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

function hasSafeKeyShape(key: string): boolean {
  if (!key || key.length > 512) {
    return false;
  }
  return !(key.includes('..') || key.includes('\\') || key.startsWith('/') || key.includes('\0'));
}

/**
 * Accepts only database object keys for writes.
 * Rejects path traversal, absolute paths, and keys outside the known prefixes.
 */
export function isSafeR2ObjectKey(key: string): boolean {
  return hasSafeKeyShape(key) && WRITABLE_PREFIXES.some((prefix) => key.startsWith(prefix));
}

/**
 * Keys the media routes (upload / delete) may touch: binaries only. The JSON
 * documents under `catalogs/` go through their own routes, which validate the
 * schema (#47).
 */
export function isSafeMediaKey(key: string): boolean {
  return hasSafeKeyShape(key) && MEDIA_PREFIXES.some((prefix) => key.startsWith(prefix));
}

/**
 * Imagem do Open Graph (#206), sempre com extensão de imagem (jpg, png, webp, avif): uma key de
 * mídia segura (`isSrcsetSafeMediaKey`) ou um caminho do próprio site (`/images/og-default.jpg`),
 * que o `SeoHead` resolve contra `Astro.site`: começa com uma `/` só, segmentos simples, sem
 * travessia.
 */
export function isSiteImage(value: string): boolean {
  if (!/\.(jpe?g|png|webp|avif)$/i.test(value)) {
    return false;
  }
  // Cada segmento começa com letra, dígito ou `_`: `.` e `..` nunca casam.
  return (
    isSrcsetSafeMediaKey(value) ||
    /^\/[A-Za-z0-9_][A-Za-z0-9._-]*(\/[A-Za-z0-9_][A-Za-z0-9._-]*)*$/.test(value)
  );
}

/**
 * Slug de projeto (#205): minúsculas e dígitos em grupos separados por `-`. É o que o admin aceita
 * no `PUT /api/showcase/:slug` e o que o `slugify` abaixo (usado pelo admin e pelo ingest) produz. O caminho da vitrine (`showcase/<slug>.json`) sai
 * dele, então ele não pode ter `/`, `.` nem `?`.
 */
export const PROJECT_SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function isProjectSlug(slug: string): boolean {
  return PROJECT_SLUG_RE.test(slug);
}

/**
 * Slug a partir de um nome ou título: sem acento, minúsculas, o resto vira `-`, até 72 caracteres.
 * Uma cópia só para o admin e o ingest (#213); o resultado sempre passa no `isProjectSlug`, e um
 * nome sem letra nem dígito vira `item`.
 */
export function slugify(value: string): string {
  const slug = value
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 72)
    // O corte pode parar num hífen: sem ele, o slug segue a regra do índice (#205).
    .replace(/-+$/g, '');
  return slug || 'item';
}

/**
 * Caminho de documento do banco, relativo ao prefixo `catalogs/` (#201): segmentos simples
 * (letras, dígitos, `.`, `_`, `-`) separados por `/`, terminando em `.json`. Recusa travessia,
 * caminho absoluto, `\\` e URL: o `db:pull` grava cada documento do índice na cópia do R2 por
 * esse caminho, e o site e o admin o leem no bucket.
 */
export function isSafeDbDocumentPath(documentPath: string): boolean {
  // Cada segmento começa com letra, dígito ou `_`: `.` e `..` nunca casam.
  return (
    documentPath.length <= 512 &&
    /^[A-Za-z0-9_][A-Za-z0-9._-]*(\/[A-Za-z0-9_][A-Za-z0-9._-]*)*\.json$/.test(documentPath)
  );
}

/**
 * Key de mídia que o site pode servir no `src` (e, nas imagens, no `srcset`): de mídia (prefixo
 * conhecido, sem travessia, nunca uma URL absoluta) e sem espaço nem vírgula, os separadores de
 * candidatos do `srcset` (#192). O schema a exige no Acervo e nas Colagens (#197), no hover dos
 * diretórios e na playlist (#203), e o site a confere de novo no `srcset`.
 */
export function isSrcsetSafeMediaKey(key: string): boolean {
  return isSafeMediaKey(key) && !/[\s,]/.test(key);
}

/**
 * A mensagem de uma key fora de `isSrcsetSafeMediaKey`, a mesma no `MediaKeySchema` e na playlist
 * escrita à mão (`music-playlist.ts`, #788). Os testes a reconhecem; nada no admin casa o texto.
 */
export const MEDIA_KEY_ERROR =
  'key de mídia inválida: prefixo de mídia, sem URL absoluta, travessia, espaço ou vírgula';
