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
 * The test fixture of the database (`packages/catalog/db/`): the same layout as the bucket's
 * `catalogs/` prefix, but **not** a mirror of R2 (#476). The E2E and the CLI tests read it, and
 * its texts are made up. `GABI_DB_DIR` points the CLIs at another folder. The copy that `db:pull`
 * downloads from R2 lives elsewhere (`scripts/lib/r2-copy.ts`); every function here takes that
 * folder as `dir`. Documents are written with `JSON.stringify`; Biome does not format the
 * fixture (see `biome.json`) because the CLIs own the formatting.
 */

export const MIRROR_DIR = process.env.GABI_DB_DIR
  ? path.resolve(process.env.GABI_DB_DIR)
  : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../db');

/**
 * O caminho no mirror (ou em `dir`, como a cópia do R2 do `db:pull`, #476); fora dele (travessia,
 * absoluto), lança antes de tocar no disco (#201).
 */
export function mirrorPath(documentPath: string, dir: string = MIRROR_DIR): string {
  const resolved = path.resolve(dir, documentPath);
  const relative = path.relative(dir, resolved);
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

export async function readMirrorJson(
  documentPath: string,
  dir: string = MIRROR_DIR
): Promise<unknown | null> {
  const filePath = mirrorPath(documentPath, dir);
  if (!existsSync(filePath)) {
    return null;
  }
  return JSON.parse(await readFile(filePath, 'utf8')) as unknown;
}

export async function writeMirrorJson(
  documentPath: string,
  data: unknown,
  dir: string = MIRROR_DIR
): Promise<string> {
  const filePath = mirrorPath(documentPath, dir);
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
  return filePath;
}

export async function removeMirrorJson(
  documentPath: string,
  dir: string = MIRROR_DIR
): Promise<void> {
  await rm(mirrorPath(documentPath, dir), { force: true });
}

export async function listMirrorShowcaseSlugs(dir: string = MIRROR_DIR): Promise<string[]> {
  try {
    const files = await readdir(mirrorPath('showcase', dir));
    return files
      .filter((file) => file.endsWith('.json') && !file.startsWith('_'))
      .map((file) => file.replace(/\.json$/, ''))
      .sort();
  } catch {
    return [];
  }
}

export async function readMirrorArchive(dir: string = MIRROR_DIR): Promise<ArchiveManifest | null> {
  const raw = await readMirrorJson(DB_DOCUMENT.catalog('archive'), dir);
  return raw ? parseArchiveManifest(raw) : null;
}

export async function readMirrorDirectory(
  category: 'branding' | 'trabalhos',
  dir: string = MIRROR_DIR
): Promise<DirectoryManifest | null> {
  const raw = await readMirrorJson(DB_DOCUMENT.catalog(category), dir);
  return raw ? parseDirectoryManifest(raw) : null;
}

export async function readMirrorColagens(
  dir: string = MIRROR_DIR
): Promise<ColagensManifest | null> {
  const raw = await readMirrorJson(DB_DOCUMENT.catalog('colagens'), dir);
  return raw ? parseColagensManifest(raw) : null;
}

/** No music manifest until the first track is saved (#39): `null`, as in the admin. */
export async function readMirrorMusic(dir: string = MIRROR_DIR): Promise<MusicManifest | null> {
  const raw = await readMirrorJson(DB_DOCUMENT.catalog('music'), dir);
  return raw ? parseMusicManifest(raw) : null;
}

export async function readMirrorCases(
  dir: string = MIRROR_DIR
): Promise<Record<string, ShowcaseCase>> {
  const slugs = await listMirrorShowcaseSlugs(dir);
  const cases: Record<string, ShowcaseCase> = {};
  for (const slug of slugs) {
    const raw = await readMirrorJson(DB_DOCUMENT.showcase(slug), dir);
    if (raw) {
      try {
        cases[slug] = parseShowcaseCase(raw);
      } catch (error) {
        // Qual arquivo falhou, para o `db:reindex` e o `db:check` (#205).
        throw new Error(
          `${DB_DOCUMENT.showcase(slug)}: ${error instanceof Error ? error.message : String(error)}`
        );
      }
    }
  }
  return cases;
}

export async function readMirrorSiteConfig(dir: string = MIRROR_DIR) {
  const raw = await readMirrorJson(DB_DOCUMENT.site, dir);
  return raw ? parseSiteConfig(raw) : null;
}

export async function readMirrorIndex(dir: string = MIRROR_DIR): Promise<DatabaseIndex | null> {
  const raw = await readMirrorJson(DB_DOCUMENT.index, dir);
  return raw ? parseDatabaseIndex(raw) : null;
}

/**
 * Rebuilds `db.json` from the mirror (or from `dir`, such as the R2 copy of `db:pull`, #476),
 * indexing only the cases a Directory lists. `where` names the folder in the errors ("no mirror",
 * "na cópia do R2").
 */
export async function reindexMirror(
  generatedBy: string,
  dir: string = MIRROR_DIR,
  where = 'no mirror'
): Promise<DatabaseIndex> {
  const archive = await readMirrorArchive(dir);
  const branding = await readMirrorDirectory('branding', dir);
  const trabalhos = await readMirrorDirectory('trabalhos', dir);
  if (!archive || !branding || !trabalhos) {
    throw new Error(`falta archive, branding ou trabalhos ${where}`);
  }
  const colagens = (await readMirrorColagens(dir)) ?? {
    version: 1,
    catalog: 'colagens',
    order: [],
    items: {},
  };
  // Same input as the admin reindex: without it `db:reindex` drops `catalogs.music` (#155).
  const music = (await readMirrorMusic(dir)) ?? undefined;
  // Same rule as the admin reindex: a case left behind by a removal must not
  // become a public /showcase page, so only listed slugs are indexed (#140).
  const listed = new Set([...directorySlugs(branding), ...directorySlugs(trabalhos)]);
  const cases = Object.values(await readMirrorCases(dir)).filter((entry) => listed.has(entry.slug));
  // Como no admin (#212): um projeto listado sem case some do site calado; falha com os slugs.
  const indexed = new Set(cases.map((entry) => entry.slug));
  const missing = [...listed].filter((slug) => !indexed.has(slug)).sort();
  if (missing.length > 0) {
    throw new Error(`projeto listado sem case ${where}: ${missing.join(', ')}`);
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
  await writeMirrorJson(DB_DOCUMENT.index, index, dir);
  return index;
}
