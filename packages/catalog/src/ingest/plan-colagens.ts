import type { ColagensItem, ColagensManifest } from '../schemas.ts';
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

/**
 * `colagem12` is the pixelated sky of the stage, not a sticker. The public
 * page reads it from `manifest.background`; everything else is a piece.
 */
export const COLAGENS_BACKGROUND_ID = 'colagem12';

export type ColagensPlanOptions = {
  files: SourceFile[];
  previous?: ColagensManifest;
  mode?: 'replace' | 'merge';
};

export type ColagensPlan = {
  manifest: ColagensManifest;
  assets: PlannedAsset[];
  droppedKeys: string[];
  warnings: string[];
};

function stem(file: SourceFile): string {
  return file.fileName.replace(/\.[a-z0-9]+$/i, '');
}

function isBackgroundFile(file: SourceFile): boolean {
  return slugify(stem(file)) === COLAGENS_BACKGROUND_ID;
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
  const { files, previous, mode = 'replace' } = options;
  const warnings: string[] = [];
  const assets: PlannedAsset[] = [];
  const takenIds = new Set<string>([COLAGENS_BACKGROUND_ID]);
  const items: Record<string, ColagensItem> = {};

  const usable = files.filter((file) => {
    if (!isSupportedMedia(file.fileName) || mediaKindOf(file.fileName) !== 'image') {
      warnings.push(`colagens: ignoring unsupported file "${file.relPath}"`);
      return false;
    }
    return true;
  });

  const ordered = [...usable].sort((a, b) => compareNatural(a.relPath, b.relPath));
  const backgroundFiles = ordered.filter(isBackgroundFile);
  const pieceFiles = ordered.filter((file) => !isBackgroundFile(file));

  if (backgroundFiles.length > 1) {
    warnings.push(
      `colagens: more than one "${COLAGENS_BACKGROUND_ID}" file; using "${backgroundFiles[0]?.relPath}"`
    );
  }

  const backgroundFile = backgroundFiles[0];
  let background = mode === 'merge' ? previous?.background : undefined;

  if (backgroundFile) {
    const baseExt = baseImageExtOf(backgroundFile.fileName);
    const key = `colagens/${COLAGENS_BACKGROUND_ID}`;
    if (!backgroundFile.width || !backgroundFile.height) {
      warnings.push(`colagens: could not measure "${backgroundFile.relPath}"; using 1×1`);
    }
    background = {
      key,
      alt: previous?.background?.alt || 'Céu',
      width: backgroundFile.width || 1,
      height: backgroundFile.height || 1,
      ext: baseExt,
    };
    pushImageAssets(assets, backgroundFile, key, baseExt);
  }

  const order: string[] = [];

  for (const file of pieceFiles) {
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
      alt: inherited?.alt || prettifyName(file.fileName),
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
  if (background) {
    for (const key of objectKeys(background.key, fallbackExt(background.ext))) {
      nextKeys.add(key);
    }
  }

  const previousEntries = [
    ...(previous ? previous.order.map((id) => previous.items[id]) : []),
    previous?.background,
  ];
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
      ...(background ? { background } : {}),
    },
    assets,
    droppedKeys: [...new Set(droppedKeys)],
    warnings,
  };
}
