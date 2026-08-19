import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { resolveMediaUrl } from './resolve-url';
import {
  type ArchiveManifest,
  type DirectoryManifest,
  parseArchiveManifest,
  parseDirectoryManifest,
  parseShowcaseCase,
  type ShowcaseCase,
} from './schemas';

export type CatalogName = 'archive' | 'branding' | 'trabalhos';

const FILE_BY_NAME: Record<CatalogName, string> = {
  archive: 'archive.manifest.json',
  branding: 'branding.manifest.json',
  trabalhos: 'trabalhos.manifest.json',
};

function catalogsDir(): string {
  // Astro prerender bundles this module under dist/; resolve from project root.
  return path.join(process.cwd(), 'src/data/catalogs');
}

function showcaseDir(): string {
  return path.join(process.cwd(), 'src/content/showcase');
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
export async function fetchCatalog(
  name: CatalogName
): Promise<ArchiveManifest | DirectoryManifest> {
  const data = await loadManifestJson(name);
  if (name === 'archive') {
    return parseArchiveManifest(data);
  }
  return parseDirectoryManifest(data);
}

export type ArchiveEntry = {
  src: string;
  alt: string;
  title: string;
  date: string;
  client?: string;
  width: number;
  height: number;
  ext?: 'jpg' | 'png' | 'webp' | 'avif';
};

export type DirectoryEntry = {
  title: string;
  slug: string;
  videoSrc: string;
};

export function listArchiveEntries(manifest: ArchiveManifest, baseUrl?: string): ArchiveEntry[] {
  return manifest.order.map((id) => {
    const item = manifest.items[id];
    return {
      src: resolveMediaUrl(item.key, baseUrl),
      alt: item.alt,
      title: item.title,
      date: item.date,
      client: item.client,
      width: item.width,
      height: item.height,
      ext: item.ext,
    };
  });
}

export function listDirectoryEntries(
  manifest: DirectoryManifest,
  baseUrl?: string
): DirectoryEntry[] {
  return manifest.order.map((id) => {
    const item = manifest.items[id];
    return {
      title: item.title,
      slug: item.slug,
      videoSrc: resolveMediaUrl(item.hover.key, baseUrl),
    };
  });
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
