import type { DbReader } from '../db-client.ts';
import { DB_DOCUMENT, type DirectoryCategory } from '../db-paths.ts';
import {
  type ArchiveManifest,
  type ColagensManifest,
  type DirectoryManifest,
  parseArchiveManifest,
  parseColagensManifest,
  parseDirectoryManifest,
  parseShowcaseCase,
  type ShowcaseCase,
} from '../schemas.ts';

/**
 * Estado atual do banco que o ingest preserva (títulos, alts, tooltips
 * editados no admin). Vem do R2, a fonte de verdade (#46, ADR 011): o mirror
 * local pode estar atrás do que o admin salvou.
 */
export type PreviousState = {
  directories: Partial<Record<DirectoryCategory, DirectoryManifest>>;
  /** Cases dos projetos listados, por slug. */
  cases: Record<string, ShowcaseCase>;
  archive?: ArchiveManifest;
  colagens?: ColagensManifest;
};

const CATEGORIES: readonly DirectoryCategory[] = ['branding', 'trabalhos'];

/**
 * Lê o estado anterior por um `DbReader` (`httpDbReader()` nos CLIs).
 * Documento ausente = catálogo vazio; erro de leitura propaga, porque ingerir
 * sem saber o estado atual é o que apaga edições do admin.
 */
export async function readPreviousState(
  read: DbReader,
  catalogs: { projects: boolean; archive: boolean; colagens: boolean }
): Promise<PreviousState> {
  const state: PreviousState = { directories: {}, cases: {} };

  if (catalogs.projects) {
    for (const category of CATEGORIES) {
      const raw = await read(DB_DOCUMENT.catalog(category));
      if (raw != null) {
        state.directories[category] = parseDirectoryManifest(raw);
      }
    }
    const slugs = CATEGORIES.flatMap((category) =>
      Object.values(state.directories[category]?.items ?? {}).map((item) => item.slug)
    );
    for (const slug of slugs) {
      const raw = await read(DB_DOCUMENT.showcase(slug));
      if (raw != null) {
        state.cases[slug] = parseShowcaseCase(raw);
      }
    }
  }

  if (catalogs.archive) {
    const raw = await read(DB_DOCUMENT.catalog('archive'));
    state.archive = raw == null ? undefined : parseArchiveManifest(raw);
  }

  if (catalogs.colagens) {
    const raw = await read(DB_DOCUMENT.catalog('colagens'));
    state.colagens = raw == null ? undefined : parseColagensManifest(raw);
  }

  return state;
}
