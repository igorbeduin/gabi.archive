import { fetchCatalogDocument, fetchShowcaseCase, listShowcaseCases } from './db-client';
import type { CatalogName } from './db-paths';
import type { ArchiveManifest, ColagensManifest, DirectoryManifest, ShowcaseCase } from './schemas';

/**
 * Node entry point (`@gabi/catalog/fetch`). Everything here reads the media
 * database described in ADR 010 — R2 first, git mirror as fallback.
 */

export {
  clearDbCache,
  type DbSource,
  type DbSourceMode,
  dbDir,
  dbSourceMode,
  fetchDatabaseIndex,
  fetchShowcaseCase,
  fetchSiteConfig,
  listShowcaseCases,
  listShowcaseSlugs,
  readDbDocument,
} from './db-client';
export type { CatalogName } from './db-paths';
export type {
  ArchiveEntry,
  ColagensBackgroundEntry,
  ColagensEntry,
  DirectoryEntry,
} from './entries';
export {
  colagensBackgroundEntry,
  listArchiveEntries,
  listColagensEntries,
  listDirectoryEntries,
} from './entries';

export async function fetchCatalog(name: 'archive'): Promise<ArchiveManifest>;
export async function fetchCatalog(name: 'branding' | 'trabalhos'): Promise<DirectoryManifest>;
export async function fetchCatalog(name: 'colagens'): Promise<ColagensManifest>;
export async function fetchCatalog(
  name: CatalogName
): Promise<ArchiveManifest | DirectoryManifest | ColagensManifest> {
  if (name === 'archive') {
    return fetchCatalogDocument('archive');
  }
  if (name === 'colagens') {
    return fetchCatalogDocument('colagens');
  }
  return fetchCatalogDocument(name);
}

/** Kept for callers written before ADR 010. */
export function loadAllShowcaseCases(): Promise<ShowcaseCase[]> {
  return listShowcaseCases();
}

/** Kept for callers written before ADR 010. */
export function loadShowcaseCase(slug: string): Promise<ShowcaseCase | null> {
  return fetchShowcaseCase(slug);
}
