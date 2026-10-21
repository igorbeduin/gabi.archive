/**
 * Database entry point (`@gabi/catalog/fetch`): readers of the media database
 * (ADR 010, ADR 011) plus the helpers that turn manifests into page entries.
 * No Node APIs, so it runs in the site's Worker.
 */

export {
  bucketDbReader,
  createDb,
  type Db,
  type DbBucket,
  DbDocumentMissingError,
  type DbReader,
  DbUnavailableError,
  httpDbReader,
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
