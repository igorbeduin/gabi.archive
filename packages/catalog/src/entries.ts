import { isSrcsetSafeMediaKey } from './db-paths';
import { DEFAULT_LOCALE, isLocaleFallback, type Locale, localize } from './locale.ts';
import { resolveMediaUrl } from './resolve-url';
import type {
  ArchiveImage,
  ArchiveManifest,
  ColagensManifest,
  DirectoryManifest,
  ImageFormat,
  MediaCopy,
} from './schemas';
import {
  archiveFormatsOf,
  colagensFallbackKey,
  colagensFormatsOf,
  isArchiveVideoKey,
  migrateColagensBackground,
} from './schemas';

/** Imagem ou vídeo do Acervo (#814): o vídeo é a `src` inteira, sem fallback nem derivados. */
export type ArchiveMediaKind = 'image' | 'video';

/** Mídia auxiliar de uma peça do Acervo (#417), já resolvida como a principal. */
export type ArchiveEntryImage = {
  kind: ArchiveMediaKind;
  src: string;
  width: number;
  height: number;
  ext?: 'jpg' | 'png' | 'webp' | 'avif';
  formats: readonly ImageFormat[];
};

/** Uma cópia menor já resolvida (#696): a URL e a largura do arquivo, em px. */
export type MediaCopyEntry = { src: string; width: number };

export type ArchiveEntry = {
  kind: ArchiveMediaKind;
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
  /** Cópias menores da principal (#696); vazia quando a peça não tem. */
  copies: MediaCopyEntry[];
  /** Descrição da peça no idioma pedido (#417); vazia quando a peça não tem. */
  description: string;
  /**
   * O título e a descrição caíram no português numa página em outro idioma (#758,
   * `isLocaleFallback`): a página os marca com `lang="pt-BR"`.
   */
  titleFallback: boolean;
  descriptionFallback: boolean;
  /** Imagens auxiliares, na ordem do catálogo (#417). O alt delas é o título. */
  images: ArchiveEntryImage[];
};

/**
 * As keys passaram pelo `mediaCopiesSchema`: cada URL é um objeto do bucket, no nome da peça. Mesmo
 * assim, como nos `sources` das Colagens (#192), só uma key segura para o `srcset` vira candidato.
 */
function mediaCopyEntries(
  copies: readonly MediaCopy[] | undefined,
  baseUrl?: string
): MediaCopyEntry[] {
  return (copies ?? [])
    .filter(({ key }) => isSrcsetSafeMediaKey(key))
    .map(({ key, width }) => ({ src: resolveMediaUrl(key, baseUrl), width }));
}

function archiveMediaKind(key: string): ArchiveMediaKind {
  return isArchiveVideoKey(key) ? 'video' : 'image';
}

/** A key passou pelo `MediaKeySchema`: a URL é sempre um objeto do bucket. */
function archiveEntryImage(image: ArchiveImage, baseUrl?: string): ArchiveEntryImage {
  return {
    kind: archiveMediaKind(image.key),
    src: resolveMediaUrl(image.key, baseUrl),
    width: image.width,
    height: image.height,
    ext: image.ext,
    formats: archiveFormatsOf(image),
  };
}

export type DirectoryEntry = {
  title: string;
  slug: string;
  videoSrc: string;
  /** Ano do case (#721); sem ano, a lista não mostra nada no lugar. */
  year?: number;
  /**
   * Cor da fonte da lista no hover deste case (#720) e dos ícones do canto na página dele (#896),
   * hex validado; sem cor, `undefined`.
   */
  textColor?: string;
};

export type ColagensEntry = {
  id: string;
  /** O fallback (PNG ou JPEG). */
  src: string;
  /** Derivados que existem no bucket, do mais leve ao mais pesado (#192): viram `<source>`. */
  sources: { srcset: string; type: `image/${ImageFormat}` }[];
  /** Cópias menores (#696); vazia quando a peça não tem. */
  copies: MediaCopyEntry[];
  title: string;
  /** Sempre o título da peça (#384). */
  alt: string;
  width: number;
  height: number;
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
      kind: archiveMediaKind(item.key),
      src: resolveMediaUrl(item.key, baseUrl),
      alt: title,
      title,
      date: item.date,
      client: item.client,
      width: item.width,
      height: item.height,
      ext: item.ext,
      formats: archiveFormatsOf(item),
      copies: mediaCopyEntries(item.copies, baseUrl),
      description: item.description ? localize(item.description, locale) : '',
      titleFallback: isLocaleFallback(item.title, locale),
      descriptionFallback: isLocaleFallback(item.description, locale),
      images: (item.images ?? []).map((image) => archiveEntryImage(image, baseUrl)),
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
      copies: mediaCopyEntries(item.copies, baseUrl),
      title: item.title,
      alt: item.title,
      width: item.width,
      height: item.height,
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
      ...(item.year === undefined ? {} : { year: item.year }),
      ...(item.textColor === undefined ? {} : { textColor: item.textColor }),
    };
  });
}
