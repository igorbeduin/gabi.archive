import type { DirectoryCategory } from './db-paths.ts';
import {
  type ArchiveManifest,
  archiveFormatsOf,
  archiveKeyHasExt,
  type ColagensManifest,
  DEFAULT_IMAGE_FORMATS,
  type DirectoryManifest,
  imageFormatsOf,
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
};

const STILL_EXT = /\.(jpe?g|png|webp|avif)$/i;

function isExternal(key: string): boolean {
  return /^(https?:|\/)/i.test(key);
}

function stemOf(key: string): string {
  return key.replace(/\.[^/.]+$/, '');
}

/** Fallback com extensão + os derivados do mesmo stem. */
function addStillWithExt(keys: Set<string>, key: string, formats: readonly string[]): void {
  keys.add(key);
  if (STILL_EXT.test(key)) {
    for (const format of formats) {
      keys.add(`${stemOf(key)}.${format}`);
    }
  }
}

export function mediaObjectKeys(state: MediaState): Set<string> {
  const keys = new Set<string>();
  const add = (key: string | undefined, fn: (key: string) => void) => {
    if (key && !isExternal(key)) {
      fn(key);
    }
  };

  for (const item of Object.values(state.archive?.items ?? {})) {
    add(item.key, (key) => {
      if (archiveKeyHasExt(key)) {
        addStillWithExt(keys, key, archiveFormatsOf(item));
        return;
      }
      keys.add(`${key}.${item.ext || 'jpg'}`);
      for (const format of archiveFormatsOf(item)) {
        keys.add(`${key}.${format}`);
      }
    });
  }

  for (const manifest of Object.values(state.directories ?? {})) {
    for (const item of Object.values(manifest?.items ?? {})) {
      add(item.hover.key, (key) => addStillWithExt(keys, key, DEFAULT_IMAGE_FORMATS));
    }
  }

  for (const entry of state.cases ?? []) {
    add(entry.videoPreview, (key) => addStillWithExt(keys, key, DEFAULT_IMAGE_FORMATS));
    for (const item of entry.media) {
      add(item.src, (key) =>
        item.type === 'image'
          ? addStillWithExt(keys, key, imageFormatsOf(item.formats))
          : keys.add(key)
      );
    }
  }

  const colagens = state.colagens;
  for (const piece of [...Object.values(colagens?.items ?? {}), colagens?.background]) {
    add(piece?.key, (key) => {
      if (STILL_EXT.test(key)) {
        addStillWithExt(keys, key, DEFAULT_IMAGE_FORMATS);
        return;
      }
      keys.add(`${key}.${piece?.ext === 'jpg' || piece?.ext === 'png' ? piece.ext : 'png'}`);
      for (const format of DEFAULT_IMAGE_FORMATS) {
        keys.add(`${key}.${format}`);
      }
    });
  }

  for (const track of Object.values(state.music?.items ?? {})) {
    add(track.key, (key) => keys.add(key));
  }

  return keys;
}

/** Objetos que `before` usava e `after` não usa mais: o que um save pode apagar. */
export function droppedMediaKeys(before: MediaState, after: MediaState): string[] {
  const kept = mediaObjectKeys(after);
  return [...mediaObjectKeys(before)].filter((key) => !kept.has(key)).sort();
}
