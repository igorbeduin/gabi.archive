import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { type CatalogName, DB_DOCUMENT } from './db-paths';
import {
  type DatabaseIndex,
  parseDatabaseIndex,
  parseSiteConfig,
  type SiteConfig,
} from './db-schemas';
import { getManifestBaseUrl } from './resolve-url';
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
} from './schemas';

/**
 * Node-side reader of the media database (ADR 010).
 *
 * R2 is the source of truth; `packages/catalog/db` is a mirror kept in git so
 * builds, tests and offline development still work. `auto` (the default) tries
 * R2 first and silently falls back to the mirror.
 */

export type DbSourceMode = 'auto' | 'remote' | 'local';
export type DbSource = 'remote' | 'local';

export type DbDocument = {
  data: unknown;
  source: DbSource;
  location: string;
};

const DEFAULT_TIMEOUT_MS = 8000;

function envValue(name: string): string | undefined {
  const fromMeta =
    typeof import.meta !== 'undefined' && import.meta.env
      ? (import.meta.env as Record<string, string | undefined>)[name]
      : undefined;
  if (fromMeta?.trim()) {
    return fromMeta.trim();
  }
  const fromProcess = typeof process !== 'undefined' ? process.env?.[name] : undefined;
  return fromProcess?.trim() || undefined;
}

export function dbSourceMode(): DbSourceMode {
  const raw = envValue('GABI_DB_SOURCE')?.toLowerCase();
  if (raw === 'remote' || raw === 'local') {
    return raw;
  }
  return 'auto';
}

function timeoutMs(): number {
  const raw = Number(envValue('GABI_DB_TIMEOUT_MS'));
  return Number.isFinite(raw) && raw > 0 ? raw : DEFAULT_TIMEOUT_MS;
}

/** Directory that mirrors the `catalogs/` prefix of the bucket. */
export function dbDir(): string {
  const override = envValue('GABI_DB_DIR');
  if (override) {
    return path.resolve(override);
  }
  const candidates = [
    // packages/catalog/src → packages/catalog/db (source, Vitest, CLIs)
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../db'),
    // Astro bundles this module into dist/.prerender/chunks, so also try the cwd
    path.resolve(process.cwd(), '../../packages/catalog/db'),
    path.resolve(process.cwd(), 'packages/catalog/db'),
  ];
  return candidates.find((dir) => existsSync(dir)) || candidates[0];
}

let documentCache = new Map<string, Promise<DbDocument>>();

export function clearDbCache(): void {
  documentCache = new Map();
}

async function readRemote(documentPath: string): Promise<DbDocument> {
  const url = `${getManifestBaseUrl()}/${documentPath}`;
  const res = await fetch(url, {
    cache: 'no-store',
    signal: AbortSignal.timeout(timeoutMs()),
  });
  if (!res.ok) {
    throw new Error(`${res.status} ${res.statusText} for ${url}`);
  }
  return { data: await res.json(), source: 'remote', location: url };
}

async function readLocal(documentPath: string): Promise<DbDocument> {
  const filePath = path.join(dbDir(), documentPath);
  const raw = await readFile(filePath, 'utf8');
  return { data: JSON.parse(raw) as unknown, source: 'local', location: filePath };
}

/**
 * Reads one database document. In `auto` mode a remote miss is not an error:
 * the mirror answers instead.
 */
export function readDbDocument(documentPath: string): Promise<DbDocument> {
  const cached = documentCache.get(documentPath);
  if (cached) {
    return cached;
  }

  const mode = dbSourceMode();
  const pending = (async () => {
    if (mode === 'local') {
      return readLocal(documentPath);
    }
    try {
      return await readRemote(documentPath);
    } catch (err) {
      if (mode === 'remote') {
        throw new Error(`db: cannot read remote "${documentPath}": ${errorText(err)}`);
      }
      return readLocal(documentPath);
    }
  })();

  documentCache.set(documentPath, pending);
  return pending;
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export async function fetchDatabaseIndex(): Promise<DatabaseIndex> {
  const { data } = await readDbDocument(DB_DOCUMENT.index);
  return parseDatabaseIndex(data);
}

export async function fetchSiteConfig(): Promise<SiteConfig> {
  const { data } = await readDbDocument(DB_DOCUMENT.site);
  return parseSiteConfig(data);
}

export async function fetchCatalogDocument(name: 'archive'): Promise<ArchiveManifest>;
export async function fetchCatalogDocument(
  name: 'branding' | 'trabalhos'
): Promise<DirectoryManifest>;
export async function fetchCatalogDocument(name: 'colagens'): Promise<ColagensManifest>;
export async function fetchCatalogDocument(name: 'music'): Promise<MusicManifest>;
export async function fetchCatalogDocument(
  name: CatalogName
): Promise<ArchiveManifest | DirectoryManifest | ColagensManifest | MusicManifest> {
  const { data } = await readDbDocument(DB_DOCUMENT.catalog(name));
  if (name === 'archive') {
    return parseArchiveManifest(data);
  }
  if (name === 'colagens') {
    return parseColagensManifest(data);
  }
  if (name === 'music') {
    return parseMusicManifest(data);
  }
  return parseDirectoryManifest(data);
}

export async function fetchShowcaseCase(slug: string): Promise<ShowcaseCase | null> {
  try {
    const { data } = await readDbDocument(DB_DOCUMENT.showcase(slug));
    return parseShowcaseCase(data);
  } catch {
    return null;
  }
}

/**
 * Enumerates the Showcase cases. R2 has no public listing, so the index is what
 * makes remote enumeration possible; the mirror falls back to reading the folder.
 */
export async function listShowcaseSlugs(): Promise<string[]> {
  if (dbSourceMode() !== 'local') {
    try {
      const index = await fetchDatabaseIndex();
      return index.projects.map((project) => project.slug);
    } catch {
      // no index yet: fall through to the mirror
    }
  }
  try {
    const files = await readdir(path.join(dbDir(), 'showcase'));
    return files
      .filter((file) => file.endsWith('.json') && !file.startsWith('_'))
      .map((file) => file.replace(/\.json$/, ''))
      .sort();
  } catch {
    return [];
  }
}

export async function listShowcaseCases(): Promise<ShowcaseCase[]> {
  const slugs = await listShowcaseSlugs();
  const cases: ShowcaseCase[] = [];
  for (const slug of slugs) {
    const entry = await fetchShowcaseCase(slug);
    if (entry) {
      cases.push(entry);
    }
  }
  return cases;
}
