import { type ColagensItem, type ColagensManifest, migrateColagensBackground } from '../schemas.ts';
import {
  type BaseImageExt,
  baseImageExtOf,
  DERIVATIVE_EXTS,
  extOf,
  isSupportedMedia,
  mediaKindOf,
} from './media-kind.ts';
import { compareNatural, prettifyName, slugify, uniqueKey } from './names.ts';
import type { PlannedAsset, SourceFile } from './types.ts';

export type ColagensPlanOptions = {
  files: SourceFile[];
  previous?: ColagensManifest;
  mode?: 'replace' | 'merge';
};

export type ColagensPlan = {
  manifest: ColagensManifest;
  assets: PlannedAsset[];
  droppedKeys: string[];
  /** Ids que saem do catálogo (peças sem arquivo na pasta, no `replace`, #91). */
  removedItems: string[];
  warnings: string[];
};

function stem(file: SourceFile): string {
  return file.fileName.replace(/\.[a-z0-9]+$/i, '');
}

function objectKeys(key: string, ext: BaseImageExt | undefined): string[] {
  const keyExt = extOf(key);
  if (keyExt === 'jpg' || keyExt === 'png' || keyExt === 'webp' || keyExt === 'avif') {
    return [key];
  }
  const fallback = ext === 'jpg' ? 'jpg' : 'png';
  return [`${key}.${fallback}`, `${key}.webp`, `${key}.avif`];
}

function pushImageAssets(
  assets: PlannedAsset[],
  file: SourceFile,
  keyBase: string,
  baseExt: BaseImageExt
): void {
  assets.push({
    source: file.relPath,
    key: `${keyBase}.${baseExt}`,
    action: extOf(file.fileName) === baseExt ? 'copy' : 'encode',
  });
  for (const derivative of DERIVATIVE_EXTS) {
    assets.push({ source: file.relPath, key: `${keyBase}.${derivative}`, action: 'encode' });
  }
}

function fallbackExt(ext: string | undefined): BaseImageExt | undefined {
  return ext === 'jpg' || ext === 'png' ? ext : undefined;
}

/**
 * Turns a folder of collage cutouts into `colagens.manifest.json` plus the
 * three objects each still image needs. Keys stay extension-less
 * (`colagens/<id>`), same contract as the Acervo.
 */
export function planColagens(options: ColagensPlanOptions): ColagensPlan {
  const { files, mode = 'replace' } = options;
  const warnings: string[] = [];
  const assets: PlannedAsset[] = [];
  const takenIds = new Set<string>();
  // Manifesto antigo com `background`: o céu volta como peça (#34).
  const previous = options.previous && migrateColagensBackground(options.previous);
  const items: Record<string, ColagensItem> = {};

  const usable = files.filter((file) => {
    if (!isSupportedMedia(file.fileName) || mediaKindOf(file.fileName) !== 'image') {
      warnings.push(`colagens: ignoring unsupported file "${file.relPath}"`);
      return false;
    }
    return true;
  });

  const ordered = [...usable].sort((a, b) => compareNatural(a.relPath, b.relPath));
  const order: string[] = [];

  for (const file of ordered) {
    const id = uniqueKey(slugify(stem(file)), takenIds);
    const inherited = previous?.items[id];
    const baseExt = baseImageExtOf(file.fileName);
    const key = `colagens/${id}`;

    if (!file.width || !file.height) {
      warnings.push(`colagens: could not measure "${file.relPath}"; using 1×1`);
    }

    items[id] = {
      id,
      key,
      title: inherited?.title || prettifyName(file.fileName),
      width: file.width || 1,
      height: file.height || 1,
      ext: baseExt,
      z: inherited?.z ?? 0,
      rotation: inherited?.rotation ?? 0,
      scale: inherited?.scale ?? 1,
    };
    order.push(id);
    pushImageAssets(assets, file, key, baseExt);
  }

  if (mode === 'merge' && previous) {
    for (const id of previous.order) {
      if (!items[id] && previous.items[id]) {
        items[id] = previous.items[id];
        order.push(id);
      }
    }
  }

  const nextKeys = new Set<string>();
  for (const item of Object.values(items)) {
    for (const key of objectKeys(item.key, fallbackExt(item.ext))) {
      nextKeys.add(key);
    }
  }
  const previousEntries = previous ? previous.order.map((id) => previous.items[id]) : [];
  const droppedKeys = previousEntries
    .flatMap((entry) => {
      if (!entry) {
        return [];
      }
      return objectKeys(entry.key, fallbackExt(entry.ext));
    })
    .filter((key) => !nextKeys.has(key));

  return {
    manifest: {
      version: 1,
      catalog: 'colagens',
      order,
      items,
    },
    assets,
    droppedKeys: [...new Set(droppedKeys)],
    removedItems: previous ? previous.order.filter((id) => !items[id]) : [],
    warnings,
  };
}
