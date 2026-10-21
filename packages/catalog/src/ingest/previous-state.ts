import { DbDocumentMissingError, type DbReader } from '../db-client.ts';
import { DB_DOCUMENT, type DirectoryCategory } from '../db-paths.ts';
import {
  type ArchiveManifest,
  type ColagensManifest,
  type DirectoryManifest,
  type MusicManifest,
  parseArchiveManifest,
  parseColagensManifest,
  parseDirectoryManifest,
  parseMusicManifest,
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
  /** Só o admin grava; entra no `db.json` que o ingest publica. */
  music?: MusicManifest;
};

const CATEGORIES: readonly DirectoryCategory[] = ['branding', 'trabalhos'];

/**
 * Lê o banco inteiro por um `DbReader` (`httpDbReader()` nos CLIs): todos os
 * catálogos entram no `db.json` que o ingest publica, mesmo com `--only`.
 *
 * Sem `db.json` a leitura é recusada: um bucket "vazio" quase sempre é uma URL
 * errada, e tratar isso como banco vazio faria o replace apagar tudo.
 * Catálogo ausente = vazio; erro de leitura propaga, porque ingerir sem saber
 * o estado atual é o que apaga edições do admin.
 */
export async function readPreviousState(read: DbReader): Promise<PreviousState> {
  if ((await read(DB_DOCUMENT.index)) == null) {
    throw new DbDocumentMissingError(DB_DOCUMENT.index);
  }

  const state: PreviousState = { directories: {}, cases: {} };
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

  const archive = await read(DB_DOCUMENT.catalog('archive'));
  state.archive = archive == null ? undefined : parseArchiveManifest(archive);
  const colagens = await read(DB_DOCUMENT.catalog('colagens'));
  state.colagens = colagens == null ? undefined : parseColagensManifest(colagens);
  const music = await read(DB_DOCUMENT.catalog('music'));
  state.music = music == null ? undefined : parseMusicManifest(music);

  return state;
}
