import { DB_DOCUMENT, MEDIA_PREFIXES } from '../db-paths.ts';
import type { DatabaseIndex } from '../db-schemas.ts';
import { DEFAULT_LOCALE, localize } from '../locale.ts';
import type {
  ArchiveManifest,
  ColagensManifest,
  DirectoryManifest,
  MusicManifest,
  ShowcaseCase,
} from '../schemas.ts';
import { migrateColagensBackground } from '../schemas.ts';

export type BuildIndexInput = {
  archive: ArchiveManifest;
  branding: DirectoryManifest;
  trabalhos: DirectoryManifest;
  colagens: ColagensManifest;
  /** Absent until the admin saves the first track. */
  music?: MusicManifest;
  cases: ShowcaseCase[];
  generatedAt?: string;
  generatedBy?: string;
};

/**
 * Builds `catalogs/db.json`. R2 exposes no public listing, so this index is how
 * a build enumerates the Showcase cases without touching the bucket API.
 */
export function buildDatabaseIndex(input: BuildIndexInput): DatabaseIndex {
  const generatedAt = input.generatedAt || new Date().toISOString();
  return {
    version: 1,
    kind: 'gabi-archive-db',
    generatedAt,
    generatedBy: input.generatedBy || 'db:ingest',
    config: { path: DB_DOCUMENT.site, updatedAt: generatedAt },
    catalogs: {
      archive: {
        path: DB_DOCUMENT.catalog('archive'),
        count: input.archive.order.length,
        updatedAt: generatedAt,
      },
      branding: {
        path: DB_DOCUMENT.catalog('branding'),
        count: input.branding.order.length,
        updatedAt: generatedAt,
      },
      trabalhos: {
        path: DB_DOCUMENT.catalog('trabalhos'),
        count: input.trabalhos.order.length,
        updatedAt: generatedAt,
      },
      colagens: {
        path: DB_DOCUMENT.catalog('colagens'),
        // O céu de um manifesto antigo (`background`) conta como peça (#34).
        count: migrateColagensBackground(input.colagens).order.length,
        updatedAt: generatedAt,
      },
      ...(input.music
        ? {
            music: {
              path: DB_DOCUMENT.catalog('music'),
              count: input.music.order.length,
              updatedAt: generatedAt,
            },
          }
        : {}),
    },
    projects: [...input.cases]
      .sort((a, b) => a.slug.localeCompare(b.slug))
      .map((entry) => ({
        slug: entry.slug,
        category: entry.category,
        path: DB_DOCUMENT.showcase(entry.slug),
        title: localize(entry.title, DEFAULT_LOCALE),
        updatedAt: generatedAt,
      })),
    mediaPrefixes: [...MEDIA_PREFIXES],
  };
}
