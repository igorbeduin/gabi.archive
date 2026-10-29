import { isSrcsetSafeMediaKey } from './db-paths';
import { DEFAULT_LOCALE, type Locale, localize } from './locale.ts';
import { resolveMediaUrl } from './resolve-url';
import type { ArchiveManifest, ColagensManifest, DirectoryManifest, ImageFormat } from './schemas';
import {
  archiveFormatsOf,
  colagensFallbackKey,
  colagensFormatsOf,
  migrateColagensBackground,
} from './schemas';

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
  /** O fallback (PNG ou JPEG). */
  src: string;
  /** Derivados que existem no bucket, do mais leve ao mais pesado (#192): viram `<source>`. */
  sources: { srcset: string; type: `image/${ImageFormat}` }[];
  alt: string;
  width: number;
  height: number;
  rotation: number;
  scale: number;
  z: number;
};

export function listArchiveEntries(
  manifest: ArchiveManifest,
  baseUrl?: string,
  locale: Locale = DEFAULT_LOCALE
): ArchiveEntry[] {
  return manifest.order.map((id) => {
    const item = manifest.items[id];
    return {
      src: resolveMediaUrl(item.key, baseUrl),
      alt: localize(item.alt, locale),
      title: localize(item.title, locale),
      date: item.date,
      client: item.client,
      width: item.width,
      height: item.height,
      ext: item.ext,
      formats: archiveFormatsOf(item),
    };
  });
}

function resolveCatalogImageUrl(key: string, ext: string | undefined, baseUrl?: string): string {
  // Uma URL absoluta passa como está; uma chave do bucket segue `colagensFallbackKey` (#196).
  const resolved = resolveMediaUrl(key, baseUrl);
  return /^https?:\/\//i.test(key.trim())
    ? resolved
    : resolveMediaUrl(colagensFallbackKey(key, ext), baseUrl);
}

export function listColagensEntries(manifest: ColagensManifest, baseUrl?: string): ColagensEntry[] {
  const current = migrateColagensBackground(manifest);
  return current.order.map((id) => {
    const item = current.items[id];
    return {
      id: item.id,
      src: resolveCatalogImageUrl(item.key, item.ext, baseUrl),
      // Só para uma key de mídia segura (#192): um `srcset` vindo de uma key com espaço, vírgula
      // ou URL absoluta poderia virar outra fonte ou apontar para fora do bucket.
      sources: (isSrcsetSafeMediaKey(item.key) ? colagensFormatsOf(item) : []).map((format) => ({
        srcset: `${resolveMediaUrl(item.key, baseUrl)}.${format}`,
        type: `image/${format}` as const,
      })),
      alt: item.alt,
      width: item.width,
      height: item.height,
      rotation: item.rotation,
      scale: item.scale,
      z: item.z,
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
