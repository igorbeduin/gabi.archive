import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DB_DOCUMENT } from '../../src/db-paths.ts';
import { type DatabaseIndex, parseDatabaseIndex, parseSiteConfig } from '../../src/db-schemas.ts';
import { directorySlugs } from '../../src/directory-slugs.ts';
import { buildDatabaseIndex } from '../../src/ingest/build-index.ts';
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
} from '../../src/schemas.ts';

/**
 * The git mirror of the bucket's `catalogs/` prefix. Documents are written with
 * `JSON.stringify`; Biome leaves this folder alone (see `biome.json`) because
 * the CLIs own the formatting.
 */

export const MIRROR_DIR = process.env.GABI_DB_DIR
  ? path.resolve(process.env.GABI_DB_DIR)
  : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../db');

/** O caminho no mirror; fora do `MIRROR_DIR` (travessia, absoluto), lança antes de tocar no disco (#201). */
export function mirrorPath(documentPath: string): string {
  const resolved = path.resolve(MIRROR_DIR, documentPath);
  const relative = path.relative(MIRROR_DIR, resolved);
  if (
    relative === '' ||
    relative === '..' ||
    relative.startsWith(`..${path.sep}`) ||
    path.isAbsolute(relative)
  ) {
    throw new Error(`caminho fora do mirror (#201): ${documentPath}`);
  }
  return resolved;
}

export async function readMirrorJson(documentPath: string): Promise<unknown | null> {
  const filePath = mirrorPath(documentPath);
  if (!existsSync(filePath)) {
    return null;
  }
  return JSON.parse(await readFile(filePath, 'utf8')) as unknown;
}

export async function writeMirrorJson(documentPath: string, data: unknown): Promise<string> {
  const filePath = mirrorPath(documentPath);
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
  return filePath;
}

export async function removeMirrorJson(documentPath: string): Promise<void> {
  await rm(mirrorPath(documentPath), { force: true });
}

export async function listMirrorShowcaseSlugs(): Promise<string[]> {
  try {
    const files = await readdir(mirrorPath('showcase'));
    return files
      .filter((file) => file.endsWith('.json') && !file.startsWith('_'))
      .map((file) => file.replace(/\.json$/, ''))
      .sort();
  } catch {
    return [];
  }
}

export async function readMirrorArchive(): Promise<ArchiveManifest | null> {
  const raw = await readMirrorJson(DB_DOCUMENT.catalog('archive'));
  return raw ? parseArchiveManifest(raw) : null;
}

export async function readMirrorDirectory(
  category: 'branding' | 'trabalhos'
): Promise<DirectoryManifest | null> {
  const raw = await readMirrorJson(DB_DOCUMENT.catalog(category));
  return raw ? parseDirectoryManifest(raw) : null;
}

export async function readMirrorColagens(): Promise<ColagensManifest | null> {
  const raw = await readMirrorJson(DB_DOCUMENT.catalog('colagens'));
  return raw ? parseColagensManifest(raw) : null;
}

/** No music manifest until the first track is saved (#39): `null`, as in the admin. */
export async function readMirrorMusic(): Promise<MusicManifest | null> {
  const raw = await readMirrorJson(DB_DOCUMENT.catalog('music'));
  return raw ? parseMusicManifest(raw) : null;
}

export async function readMirrorCases(): Promise<Record<string, ShowcaseCase>> {
  const slugs = await listMirrorShowcaseSlugs();
  const cases: Record<string, ShowcaseCase> = {};
  for (const slug of slugs) {
    const raw = await readMirrorJson(DB_DOCUMENT.showcase(slug));
    if (raw) {
      try {
        cases[slug] = parseShowcaseCase(raw);
      } catch (error) {
        // Qual arquivo falhou, para o `db:reindex` e o `db:push` (#205).
        throw new Error(
          `${DB_DOCUMENT.showcase(slug)}: ${error instanceof Error ? error.message : String(error)}`
        );
      }
    }
  }
  return cases;
}

export async function readMirrorSiteConfig() {
  const raw = await readMirrorJson(DB_DOCUMENT.site);
  return raw ? parseSiteConfig(raw) : null;
}

export async function readMirrorIndex(): Promise<DatabaseIndex | null> {
  const raw = await readMirrorJson(DB_DOCUMENT.index);
  return raw ? parseDatabaseIndex(raw) : null;
}

/** Rebuilds `db.json` from the mirror, indexing only the cases a Directory lists. */
export async function reindexMirror(generatedBy: string): Promise<DatabaseIndex> {
  const archive = await readMirrorArchive();
  const branding = await readMirrorDirectory('branding');
  const trabalhos = await readMirrorDirectory('trabalhos');
  if (!archive || !branding || !trabalhos) {
    throw new Error('mirror: missing one of archive/branding/trabalhos manifests');
  }
  const colagens = (await readMirrorColagens()) ?? {
    version: 1,
    catalog: 'colagens',
    order: [],
    items: {},
  };
  // Same input as the admin reindex: without it `db:reindex` drops `catalogs.music` (#155).
  const music = (await readMirrorMusic()) ?? undefined;
  // Same rule as the admin reindex: a case left behind by a removal must not
  // become a public /showcase page, so only listed slugs are indexed (#140).
  const listed = new Set([...directorySlugs(branding), ...directorySlugs(trabalhos)]);
  const cases = Object.values(await readMirrorCases()).filter((entry) => listed.has(entry.slug));
  // Como no admin (#212): um projeto listado sem case some do site calado; falha com os slugs.
  const indexed = new Set(cases.map((entry) => entry.slug));
  const missing = [...listed].filter((slug) => !indexed.has(slug)).sort();
  if (missing.length > 0) {
    throw new Error(`projeto listado sem case no mirror: ${missing.join(', ')}`);
  }
  const index = buildDatabaseIndex({
    archive,
    branding,
    trabalhos,
    colagens,
    music,
    cases,
    generatedBy,
  });
  // O índice só é gravado se os leitores o aceitam (#205): um slug fora da regra quebraria todos.
  parseDatabaseIndex(index);
  await writeMirrorJson(DB_DOCUMENT.index, index);
  return index;
}

/** Every document path the mirror holds, in publish order. */
export async function listMirrorDocuments(): Promise<string[]> {
  const slugs = await listMirrorShowcaseSlugs();
  return [
    DB_DOCUMENT.site,
    DB_DOCUMENT.catalog('archive'),
    DB_DOCUMENT.catalog('branding'),
    DB_DOCUMENT.catalog('trabalhos'),
    DB_DOCUMENT.catalog('colagens'),
    ...slugs.map((slug) => DB_DOCUMENT.showcase(slug)),
    DB_DOCUMENT.index,
  ].filter((documentPath) => existsSync(mirrorPath(documentPath)));
}
