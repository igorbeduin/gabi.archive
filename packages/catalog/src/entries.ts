import { resolveMediaUrl } from './resolve-url';
import type { ArchiveManifest, ColagensManifest, DirectoryManifest, ImageFormat } from './schemas';
import { imageFormatsOf } from './schemas';

export type ArchiveEntry = {
  src: string;
  alt: string;
  title: string;
  date: string;
  client?: string;
  width: number;
  height: number;
  ext?: 'jpg' | 'png' | 'webp' | 'avif';
  formats: readonly ImageFormat[];
};

export type DirectoryEntry = {
  title: string;
  slug: string;
  videoSrc: string;
};

export type ColagensEntry = {
  id: string;
  src: string;
  alt: string;
  width: number;
  height: number;
  rotation: number;
  scale: number;
  z: number;
};

export type ColagensBackgroundEntry = {
  src: string;
  alt: string;
  width: number;
  height: number;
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
      formats: imageFormatsOf(item.formats),
    };
  });
}

function resolveCatalogImageUrl(key: string, ext: string | undefined, baseUrl?: string): string {
  const resolved = resolveMediaUrl(key, baseUrl);
  return /\.[a-z0-9]{2,5}$/i.test(resolved) ? resolved : `${resolved}.${ext ?? 'jpg'}`;
}

export function listColagensEntries(manifest: ColagensManifest, baseUrl?: string): ColagensEntry[] {
  return manifest.order.map((id) => {
    const item = manifest.items[id];
    return {
      id: item.id,
      src: resolveCatalogImageUrl(item.key, item.ext, baseUrl),
      alt: item.alt,
      width: item.width,
      height: item.height,
      rotation: item.rotation,
      scale: item.scale,
      z: item.z,
    };
  });
}

export function colagensBackgroundEntry(
  manifest: ColagensManifest,
  baseUrl?: string
): ColagensBackgroundEntry | null {
  const background = manifest.background;
  if (!background) {
    return null;
  }
  return {
    src: resolveCatalogImageUrl(background.key, background.ext, baseUrl),
    alt: background.alt,
    width: background.width,
    height: background.height,
  };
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
