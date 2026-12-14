import type { DirectoryCategory } from './db-paths.ts';
import {
  type ArchiveManifest,
  archiveFormatsOf,
  type ColagensManifest,
  colagensFallbackKey,
  colagensFormatsOf,
  DEFAULT_IMAGE_FORMATS,
  type DirectoryManifest,
  type ImageFormat,
  imageFormatsOf,
  isArchiveVideoKey,
  isShowcaseMedia,
  type MediaCopy,
  type MusicManifest,
  type ShowcaseCase,
} from './schemas.ts';

/**
 * Objetos do bucket que um estado do banco usa (#60): o fallback de cada
 * imagem e os derivados que o `ResponsiveImage` pode pedir.
 *
 * É um **superconjunto** de propósito. Uma chave a mais aqui só impede que um
 * objeto seja apagado; uma chave a menos apagaria mídia no ar. Por isso o
 * hover e as peças de colagem sem `formats` contam os derivados do ingest
 * (`.avif`/`.webp`) mesmo quando o upload do admin não os criou.
 */
export type MediaState = {
  archive?: ArchiveManifest;
  directories?: Partial<Record<DirectoryCategory, DirectoryManifest>>;
  cases?: Iterable<ShowcaseCase>;
  colagens?: ColagensManifest;
  music?: MusicManifest;
  /** `site.json` → `site.ogImage`. */
  ogImage?: string;
};

const HAS_EXT = /\.[a-z0-9]{2,5}$/i;

function isExternal(key: string): boolean {
  return /^(https?:|\/)/i.test(key);
}

function stemOf(key: string): string {
  return key.replace(/\.[^/.]+$/, '');
}

/**
 * Fallback do `<picture>` de uma imagem de case (`ShowcaseMedia`): a extensão
 * real da chave, jpeg conta como jpg, o resto vira png.
 */
export function showcaseFallbackExt(src: string): 'jpg' | 'png' | 'webp' | 'avif' {
  const ext = src.toLowerCase().split('.').pop();
  if (ext === 'jpg' || ext === 'jpeg') {
    return 'jpg';
  }
  if (ext === 'webp' || ext === 'avif') {
    return ext;
  }
  return 'png';
}

/**
 * Colagens (`listColagensEntries`): o fallback de `colagensFallbackKey` (#196) e o
 * `<key>.<formato>` de cada derivado de `colagensFormatsOf` (#192), que é o que o site pede.
 * Por garantia, os derivados do ingest a partir do stem e, numa key sem extensão, o png.
 */
function addColagensPiece(
  key: string,
  piece: { ext?: string; formats?: readonly ImageFormat[] } | undefined,
  keys: Set<string>,
  still: (key: string, fallbacks: readonly string[], formats: readonly string[]) => void
) {
  const fallback = colagensFallbackKey(key, piece?.ext);
  for (const format of colagensFormatsOf({ key, formats: piece?.formats })) {
    keys.add(`${key}.${format}`);
  }
  still(fallback, fallback === key ? [] : ['png'], DEFAULT_IMAGE_FORMATS);
}

export function mediaObjectKeys(state: MediaState): Set<string> {
  const keys = new Set<string>();
  const add = (key: string | undefined, fn: (key: string) => void) => {
    if (key && !isExternal(key)) {
      fn(key);
    }
  };
  /** A chave como está + `<stem>.<fallback>` + `<stem>.<derivado>` (o que o `ResponsiveImage` pede). */
  const still = (key: string, fallbacks: readonly string[], formats: readonly string[]) => {
    if (HAS_EXT.test(key)) {
      keys.add(key);
    }
    const stem = stemOf(key);
    for (const ext of [...fallbacks, ...formats]) {
      keys.add(`${stem}.${ext}`);
    }
  };
  /** As cópias menores (#696) são parte da peça: nunca órfãs enquanto o documento as cita. */
  const addCopies = (copies: readonly MediaCopy[] | undefined) => {
    for (const copy of copies ?? []) {
      keys.add(copy.key);
    }
  };

  // Acervo (`ArchiveItem`): tira a extensão da chave e pede `<stem>.<ext ?? jpg>`.
  // As auxiliares (#417) seguem a mesma regra da principal: sem elas aqui, a limpeza as apagaria.
  // Vídeo (#814), principal ou auxiliar: a chave é o objeto, como no Showcase.
  const archiveImages = Object.values(state.archive?.items ?? {}).flatMap((item) => [
    item,
    ...(item.images ?? []),
  ]);
  for (const image of archiveImages) {
    add(image.key, (key) =>
      isArchiveVideoKey(key)
        ? keys.add(key)
        : still(key, [image.ext ?? 'jpg'], archiveFormatsOf(image))
    );
    addCopies(image.copies);
  }

  // Hover e videoPreview: a chave como está; os derivados do ingest por garantia.
  for (const manifest of Object.values(state.directories ?? {})) {
    for (const item of Object.values(manifest?.items ?? {})) {
      add(item.hover.key, (key) => still(key, [], DEFAULT_IMAGE_FORMATS));
    }
  }

  // Cases (`ShowcaseMedia`): imagem pede `<stem>.<fallbackExt>` + formats; vídeo e gif, a chave.
  for (const entry of state.cases ?? []) {
    add(entry.videoPreview, (key) => still(key, [], DEFAULT_IMAGE_FORMATS));
    for (const item of entry.media.filter(isShowcaseMedia)) {
      add(item.src, (key) =>
        item.type === 'image'
          ? still(key, [showcaseFallbackExt(key)], imageFormatsOf(item.formats))
          : keys.add(key)
      );
    }
  }

  const colagens = state.colagens;
  for (const piece of [...Object.values(colagens?.items ?? {}), colagens?.background]) {
    add(piece?.key, (key) => addColagensPiece(key, piece, keys, still));
    addCopies(piece?.copies);
  }

  for (const track of Object.values(state.music?.items ?? {})) {
    add(track.key, (key) => keys.add(key));
  }

  // Imagem de compartilhamento (`SeoHead`), quando é chave do bucket.
  add(state.ogImage, (key) => keys.add(key));

  return keys;
}
