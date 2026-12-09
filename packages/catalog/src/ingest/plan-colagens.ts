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
import { comparePositions, previousPositions } from './order.ts';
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

/** Os objetos da peça, com as cópias menores (#696). */
function objectKeys(item: ColagensItem): string[] {
  const { key } = item;
  const copies = (item.copies ?? []).map((copy) => copy.key);
  const keyExt = extOf(key);
  if (keyExt === 'jpg' || keyExt === 'png' || keyExt === 'webp' || keyExt === 'avif') {
    return [key, ...copies];
  }
  const fallback = item.ext === 'jpg' ? 'jpg' : 'png';
  return [`${key}.${fallback}`, `${key}.webp`, `${key}.avif`, ...copies];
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
  // Ordem (#496, como o Acervo na #408): o que já existe mantém a posição de `previous.order`
  // (arrumada no admin); o que é novo vai para o fim, na ordem natural da pasta.
  const previousIndex = previousPositions(previous);
  const ranked: { id: string; position: number }[] = [];

  for (const file of ordered) {
    const id = uniqueKey(slugify(stem(file)), takenIds);
    const inherited = previous?.items[id];
    const baseExt = baseImageExtOf(file.fileName);
    const key = `colagens/${id}`;

    if (!file.width || !file.height) {
      warnings.push(`colagens: could not measure "${file.relPath}"; using 1×1`);
    }

    // Sem `copies` (#696): o arquivo da pasta regrava a imagem, e as cópias salvas seriam da
    // anterior.
    items[id] = {
      id,
      key,
      title: inherited?.title || prettifyName(file.fileName),
      width: file.width || 1,
      height: file.height || 1,
      ext: baseExt,
    };
    ranked.push({ id, position: previousIndex(id) });
    pushImageAssets(assets, file, key, baseExt);
  }

  if (mode === 'merge' && previous) {
    for (const id of previous.order) {
      if (!items[id] && previous.items[id]) {
        items[id] = previous.items[id];
        // No merge, a peça que só o R2 tem fica na posição dela.
        ranked.push({ id, position: previousIndex(id) });
      }
    }
  }

  // `sort` é estável: empates (só entre peças novas) mantêm a ordem natural da pasta.
  const order = ranked
    .sort((a, b) => comparePositions([a.position], [b.position]))
    .map((entry) => entry.id);

  const nextKeys = new Set<string>();
  for (const item of Object.values(items)) {
    for (const key of objectKeys(item)) {
      nextKeys.add(key);
    }
  }
  const previousEntries = previous ? previous.order.map((id) => previous.items[id]) : [];
  const droppedKeys = previousEntries
    .flatMap((entry) => (entry ? objectKeys(entry) : []))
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
