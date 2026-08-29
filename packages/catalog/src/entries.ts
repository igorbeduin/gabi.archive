import { resolveMediaUrl } from './resolve-url';
import type { ArchiveManifest, DirectoryManifest } from './schemas';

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
