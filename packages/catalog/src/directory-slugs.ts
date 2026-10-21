import type { DirectoryManifest } from './schemas.ts';

/**
 * Branding e Trabalhos guardam o case no mesmo caminho
 * (`catalogs/showcase/<slug>.json`), então um slug não pode existir nas duas
 * listagens: o save de uma board sobrescreveria o case da outra (#61).
 */

/** Slugs listados num manifesto de Directory (null/undefined = nenhum). */
export function directorySlugs(manifest: DirectoryManifest | null | undefined): Set<string> {
  const slugs = new Set<string>();
  for (const item of Object.values(manifest?.items ?? {})) {
    slugs.add(item.slug);
  }
  return slugs;
}

/** Slugs que aparecem nas duas listagens, em ordem alfabética. */
export function crossDirectorySlugConflicts(
  branding: DirectoryManifest | null | undefined,
  trabalhos: DirectoryManifest | null | undefined
): string[] {
  const other = directorySlugs(trabalhos);
  return [...directorySlugs(branding)].filter((slug) => other.has(slug)).sort();
}
