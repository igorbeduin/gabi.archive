import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  type ArchiveManifest,
  type ColagensManifest,
  type DirectoryManifest,
  parseArchiveManifest,
  parseColagensManifest,
  parseDirectoryManifest,
  parseShowcaseCase,
  type ShowcaseCase,
} from './schemas';

export type { ArchiveEntry, DirectoryEntry } from './entries';
export { listArchiveEntries, listDirectoryEntries } from './entries';

export type CatalogName = 'archive' | 'branding' | 'trabalhos' | 'colagens';

const FILE_BY_NAME: Record<CatalogName, string> = {
  archive: 'archive.manifest.json',
  branding: 'branding.manifest.json',
  trabalhos: 'trabalhos.manifest.json',
  colagens: 'colagens.manifest.json',
};

function catalogsDir(): string {
  const candidates = [
    // packages/catalog/src → packages/catalog/manifests (Vitest / source)
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../manifests'),
    // Astro prerender bundles this module into dist/.prerender/chunks
    path.resolve(process.cwd(), '../../packages/catalog/manifests'),
    path.resolve(process.cwd(), 'packages/catalog/manifests'),
  ];
  for (const dir of candidates) {
    if (existsSync(path.join(dir, 'archive.manifest.json'))) {
      return dir;
    }
  }
  return candidates[0];
}

function showcaseDir(): string {
  const candidates = [
    path.join(process.cwd(), 'src/content/showcase'),
    path.join(process.cwd(), '../web/src/content/showcase'),
    path.join(process.cwd(), 'apps/web/src/content/showcase'),
  ];
  for (const dir of candidates) {
    if (existsSync(dir)) {
      return dir;
    }
  }
  return candidates[0];
}

async function loadManifestJson(name: CatalogName): Promise<unknown> {
  const remoteBase =
    typeof import.meta !== 'undefined' ? import.meta.env?.PUBLIC_MEDIA_MANIFEST_BASE : undefined;
  const fileName = FILE_BY_NAME[name];

  if (remoteBase) {
    const url = `${remoteBase.replace(/\/+$/, '')}/${fileName}`;
    const res = await fetch(url);
    if (!res.ok) {
      throw new Error(`fetchCatalog(${name}): ${res.status} ${res.statusText} for ${url}`);
    }
    return res.json();
  }

  const filePath = path.join(catalogsDir(), fileName);
  const raw = await readFile(filePath, 'utf8');
  return JSON.parse(raw) as unknown;
}

export async function fetchCatalog(name: 'archive'): Promise<ArchiveManifest>;
export async function fetchCatalog(name: 'branding' | 'trabalhos'): Promise<DirectoryManifest>;
export async function fetchCatalog(name: 'colagens'): Promise<ColagensManifest>;
export async function fetchCatalog(
  name: CatalogName
): Promise<ArchiveManifest | DirectoryManifest | ColagensManifest> {
  const data = await loadManifestJson(name);
  if (name === 'archive') {
    return parseArchiveManifest(data);
  }
  if (name === 'colagens') {
    return parseColagensManifest(data);
  }
  return parseDirectoryManifest(data);
}

export async function loadAllShowcaseCases(): Promise<ShowcaseCase[]> {
  try {
    const dir = showcaseDir();
    const files = await readdir(dir);
    const jsonFiles = files.filter((f) => f.endsWith('.json') && !f.startsWith('_'));
    const cases: ShowcaseCase[] = [];
    for (const file of jsonFiles) {
      const raw = await readFile(path.join(dir, file), 'utf8');
      cases.push(parseShowcaseCase(JSON.parse(raw)));
    }
    return cases;
  } catch {
    return [];
  }
}

export async function loadShowcaseCase(slug: string): Promise<ShowcaseCase | null> {
  try {
    const filePath = path.join(showcaseDir(), `${slug}.json`);
    const raw = await readFile(filePath, 'utf8');
    return parseShowcaseCase(JSON.parse(raw));
  } catch {
    return null;
  }
}
