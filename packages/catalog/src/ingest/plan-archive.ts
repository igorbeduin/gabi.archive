import type { ArchiveItem, ArchiveManifest } from '../schemas.ts';
import {
  baseImageExtOf,
  DERIVATIVE_EXTS,
  extOf,
  isSupportedMedia,
  mediaKindOf,
} from './media-kind.ts';
import { compareNatural, parseTitleAndDate, slugify, uniqueKey } from './names.ts';
import type { ArchiveSidecar, PlannedAsset, SourceFile } from './types.ts';

export type ArchivePlanOptions = {
  files: SourceFile[];
  sidecar?: ArchiveSidecar;
  /** Previous manifest; matching ids keep their edited metadata. */
  previous?: ArchiveManifest;
  /**
   * `replace` publishes exactly what the folder holds (the default: the folder
   * is the gallery). `merge` also keeps previous items the folder does not have.
   */
  mode?: 'replace' | 'merge';
};

export type ArchivePlan = {
  manifest: ArchiveManifest;
  assets: PlannedAsset[];
  /** Keys the previous manifest referenced and the new one no longer does. */
  droppedKeys: string[];
  warnings: string[];
};

function sidecarEntry(sidecar: ArchiveSidecar | undefined, file: SourceFile) {
  if (!sidecar?.items) {
    return undefined;
  }
  const withoutExt = file.fileName.replace(/\.[a-z0-9]+$/i, '');
  return (
    sidecar.items[file.relPath] ||
    sidecar.items[file.fileName] ||
    sidecar.items[withoutExt] ||
    undefined
  );
}

function sidecarPosition(
  sidecar: ArchiveSidecar | undefined,
  file: SourceFile,
  id: string
): number {
  const order = sidecar?.order;
  if (!order) {
    return Number.POSITIVE_INFINITY;
  }
  const withoutExt = file.fileName.replace(/\.[a-z0-9]+$/i, '');
  const index = order.findIndex(
    (entry) =>
      entry === file.relPath || entry === file.fileName || entry === withoutExt || entry === id
  );
  return index === -1 ? Number.POSITIVE_INFINITY : index;
}

/**
 * Turns the `archive/` folder into the Acervo catalog plus the objects the
 * gallery needs. Item keys stay extension-less: `ResponsiveImage` appends the
 * format it wants.
 */
export function planArchive(options: ArchivePlanOptions): ArchivePlan {
  const { files, sidecar, previous, mode = 'replace' } = options;
  const warnings: string[] = [];
  const assets: PlannedAsset[] = [];
  const takenIds = new Set<string>();
  const items: Record<string, ArchiveItem> = {};

  const usable = files.filter((file) => {
    if (!isSupportedMedia(file.fileName)) {
      warnings.push(`archive: ignoring unsupported file "${file.relPath}"`);
      return false;
    }
    if (mediaKindOf(file.fileName) !== 'image') {
      warnings.push(`archive: ignoring non-image file "${file.relPath}"`);
      return false;
    }
    return true;
  });

  const planned = usable.map((file) => {
    const entry = sidecarEntry(sidecar, file);
    const parsed = parseTitleAndDate(file.fileName);
    const id = uniqueKey(slugify(entry?.id || parsed.title || file.fileName), takenIds);
    return { file, entry, parsed, id };
  });

  planned.sort((a, b) => {
    const left = sidecarPosition(sidecar, a.file, a.id);
    const right = sidecarPosition(sidecar, b.file, b.id);
    // Unlisted files share Infinity, and subtracting those gives NaN — which
    // leaves the sort order undefined.
    return left === right ? compareNatural(a.file.relPath, b.file.relPath) : left - right;
  });

  for (const { file, entry, parsed, id } of planned) {
    const inherited = previous?.items[id];
    const baseExt = baseImageExtOf(file.fileName);
    const keyBase = `archive/${id}`;

    if (!file.width || !file.height) {
      warnings.push(`archive: could not measure "${file.relPath}"; using 1×1`);
    }

    const title = entry?.title || parsed.title || inherited?.title || id;

    items[id] = {
      id,
      key: keyBase,
      alt: entry?.alt || inherited?.alt || title,
      title,
      date: entry?.date ?? (parsed.date || inherited?.date || ''),
      ...(entry?.client || inherited?.client ? { client: entry?.client || inherited?.client } : {}),
      width: file.width || 1,
      height: file.height || 1,
      ext: baseExt,
    };

    assets.push({
      source: file.relPath,
      key: `${keyBase}.${baseExt}`,
      action: extOf(file.fileName) === baseExt ? 'copy' : 'encode',
    });
    for (const ext of DERIVATIVE_EXTS) {
      assets.push({ source: file.relPath, key: `${keyBase}.${ext}`, action: 'encode' });
    }
  }

  const order = planned.map((entry) => entry.id);

  if (mode === 'merge' && previous) {
    for (const id of previous.order) {
      if (!items[id] && previous.items[id]) {
        items[id] = previous.items[id];
        order.push(id);
      }
    }
  }

  const nextKeys = new Set(Object.values(items).map((item) => item.key));
  const droppedKeys = previous
    ? previous.order
        .map((id) => previous.items[id]?.key)
        .filter((key): key is string => Boolean(key) && !nextKeys.has(key))
    : [];

  return {
    manifest: { version: 1, catalog: 'archive', order, items },
    assets,
    droppedKeys: [...new Set(droppedKeys)],
    warnings,
  };
}
