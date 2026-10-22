import { type DatabaseIndex, parseSiteConfig, SITE_LOCALIZED_PATHS } from './db-schemas.ts';
import { type LocalizedPaths, normalizeLocalized } from './locale.ts';
import {
  ARCHIVE_LOCALIZED_PATHS,
  parseArchiveManifest,
  parseShowcaseCase,
  SHOWCASE_LOCALIZED_PATHS,
} from './schemas.ts';

/**
 * Migration of the bilingual fields (ADR 013, #71): every translatable value
 * still stored as a plain string becomes `{ pt }`. Pure, so the CLI
 * (`db:migrate-locales`) only reads, prints and writes.
 */

export type LocaleDocumentKind = 'site' | 'archive' | 'showcase';

export type LocaleMigrationTarget = { path: string; kind: LocaleDocumentKind };

export type LocaleMigrationResult = LocaleMigrationTarget & {
  data: unknown;
  /** Plain values turned into `{ pt }`. 0 = the document is already migrated. */
  converted: number;
};

const KINDS: Record<
  LocaleDocumentKind,
  { paths: LocalizedPaths; parse: (data: unknown) => unknown }
> = {
  site: { paths: SITE_LOCALIZED_PATHS, parse: parseSiteConfig },
  archive: { paths: ARCHIVE_LOCALIZED_PATHS, parse: parseArchiveManifest },
  showcase: { paths: SHOWCASE_LOCALIZED_PATHS, parse: parseShowcaseCase },
};

/** The documents with translatable fields, as the index lists them. */
export function localeMigrationTargets(index: DatabaseIndex): LocaleMigrationTarget[] {
  return [
    { path: index.config.path, kind: 'site' },
    { path: index.catalogs.archive.path, kind: 'archive' },
    ...index.projects.map((project) => ({ path: project.path, kind: 'showcase' as const })),
  ];
}

/**
 * Validates `data` before and after: a document the schema rejects is not
 * touched (the error names it), and the result is guaranteed to parse.
 * Works on the raw JSON, so fields the schema does not know survive.
 */
export function migrateLocaleDocument(
  target: LocaleMigrationTarget,
  data: unknown
): LocaleMigrationResult {
  const { paths, parse } = KINDS[target.kind];
  try {
    parse(data);
  } catch (err) {
    throw new Error(`${target.path}: invalid before migration: ${String(err)}`);
  }
  const { document, converted } = normalizeLocalized(data, paths);
  parse(document);
  return { ...target, data: document, converted };
}
