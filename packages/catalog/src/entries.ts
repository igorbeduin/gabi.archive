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
  /** Sempre o título, no idioma pedido (#384): nunca lido do manifesto. */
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
  title: string;
  /** Sempre o título da peça (#384). */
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
    const title = localize(item.title, locale);
    return {
      src: resolveMediaUrl(item.key, baseUrl),
      alt: title,
      title,
      date: item.date,
      client: item.client,
      width: item.width,
      height: item.height,
      ext: item.ext,
      formats: archiveFormatsOf(item),
    };
  });
}

export function listColagensEntries(manifest: ColagensManifest, baseUrl?: string): ColagensEntry[] {
  const current = migrateColagensBackground(manifest);
  return current.order.map((id) => {
    const item = current.items[id];
    return {
      id: item.id,
      // A key já passou pelo `MediaKeySchema` (#197), que recusa URL absoluta: o fallback é
      // sempre um objeto do bucket, pela regra única de `colagensFallbackKey` (#196).
      src: resolveMediaUrl(colagensFallbackKey(item.key, item.ext), baseUrl),
      // Só para uma key de mídia segura (#192): um `srcset` vindo de uma key com espaço, vírgula
      // ou URL absoluta poderia virar outra fonte ou apontar para fora do bucket.
      sources: (isSrcsetSafeMediaKey(item.key) ? colagensFormatsOf(item) : []).map((format) => ({
        srcset: `${resolveMediaUrl(item.key, baseUrl)}.${format}`,
        type: `image/${format}` as const,
      })),
      title: item.title,
      alt: item.title,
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
