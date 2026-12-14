import type { ArchiveImage, ArchiveItem, ArchiveManifest, DirectoryManifest } from '../schemas.ts';
import { archiveFormatsOf, archiveKeyHasExt, isArchiveVideoKey } from '../schemas.ts';
import { declaredOver } from './inherit.ts';
import {
  baseImageExtOf,
  DERIVATIVE_EXTS,
  extOf,
  isSupportedMedia,
  mediaKindOf,
} from './media-kind.ts';
import {
  ARCHIVE_CATEGORY_LABELS,
  compactPrefix,
  compareNatural,
  parseArchiveName,
  parseTitleAndDate,
  slugify,
  uniqueKey,
} from './names.ts';
import { comparePositions, previousPositions } from './order.ts';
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
  /**
   * Manifestos de Directory: o slug de cada case é um prefixo conhecido nos
   * nomes de arquivo, que sai do título da peça (#292).
   */
  directories?: { branding?: DirectoryManifest; trabalhos?: DirectoryManifest };
};

export type ArchivePlan = {
  manifest: ArchiveManifest;
  assets: PlannedAsset[];
  /** Object keys the previous catalog had and the new one no longer does. */
  droppedKeys: string[];
  /**
   * Ids que o catálogo anterior tinha e o novo não tem: no `replace`, os itens
   * sem arquivo na pasta (inclusive os enviados pelo admin, #91). O CLI exige
   * `--allow-remove`.
   */
  removedItems: string[];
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

/**
 * The objects `ResponsiveImage` asks for, with the smaller copies (#696). Prune deletes these, not
 * the stem.
 */
function objectKeysForImage(image: ArchiveImage): string[] {
  const copies = (image.copies ?? []).map((copy) => copy.key);
  if (archiveKeyHasExt(image.key) || isArchiveVideoKey(image.key)) {
    // Upload do admin antes da #41, ou um vídeo (#814): a key é o único objeto.
    return [image.key, ...copies];
  }
  const ext = image.ext ?? 'jpg';
  const formats = archiveFormatsOf(image);
  const derivatives = (['webp', 'avif'] as const).filter((format) => formats.includes(format));
  return [
    `${image.key}.${ext}`,
    ...derivatives.map((format) => `${image.key}.${format}`),
    ...copies,
  ];
}

/** A principal e as auxiliares (#417): uma peça que sai do Acervo leva as duas. */
function objectKeysForItem(item: ArchiveItem): string[] {
  return [item, ...(item.images ?? [])].flatMap(objectKeysForImage);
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

/** Prefixos conhecidos (em `compactPrefix`) → nome legível: categorias fixas e cases. */
export function archivePrefixLabels(
  directories: ArchivePlanOptions['directories']
): Map<string, string> {
  const labels = new Map(Object.entries(ARCHIVE_CATEGORY_LABELS));
  for (const manifest of [directories?.branding, directories?.trabalhos]) {
    for (const item of Object.values(manifest?.items ?? {})) {
      if (item.title.trim()) {
        labels.set(compactPrefix(item.slug), item.title.trim());
      }
    }
  }
  return labels;
}

/**
 * Turns the `archive/` folder into the Acervo catalog plus the objects the
 * gallery needs. Item keys stay extension-less: `ResponsiveImage` appends the
 * format it wants.
 */
export function planArchive(options: ArchivePlanOptions): ArchivePlan {
  const { files, sidecar, previous, mode = 'replace', directories } = options;
  const prefixLabels = archivePrefixLabels(directories);
  const warnings: string[] = [];
  const assets: PlannedAsset[] = [];
  const takenIds = new Set<string>();
  const items: Record<string, ArchiveItem> = {};

  const usable = files.filter((file) => {
    if (!isSupportedMedia(file.fileName)) {
      warnings.push(`archive: ignoring unsupported file "${file.relPath}"`);
      return false;
    }
    const kind = mediaKindOf(file.fileName);
    if (kind === 'image') {
      return true;
    }
    if (kind === 'video') {
      warnings.push(
        `archive: publishing first-frame poster for "${file.relPath}"; video stays off the bucket`
      );
      return true;
    }
    warnings.push(`archive: ignoring non-still file "${file.relPath}"`);
    return false;
  });

  if (usable.length === 0 && mode === 'replace' && previous && previous.order.length > 0) {
    warnings.push(
      'archive: no stills found; keeping the previous catalog (refusing empty replace)'
    );
    return { manifest: previous, assets: [], droppedKeys: [], removedItems: [], warnings };
  }

  const planned = usable.map((file) => {
    const entry = sidecarEntry(sidecar, file);
    // O id continua vindo do nome tratado como antes: a heurística nova não move key (#292).
    const parsed = parseTitleAndDate(file.fileName);
    const id = uniqueKey(slugify(entry?.id || parsed.title || file.fileName), takenIds);
    const named = parseArchiveName(file.fileName, prefixLabels);
    return { file, entry, parsed, named, id };
  });

  // Ordem (#408): o `order` do `archive.json` vence; depois, a ordem anterior (R2, arrumada
  // no admin) para o que já existe; o que é novo vai para o fim, na ordem natural da pasta.
  const previousIndex = previousPositions(previous);
  planned.sort(
    (a, b) =>
      comparePositions(
        [sidecarPosition(sidecar, a.file, a.id), previousIndex(a.id)],
        [sidecarPosition(sidecar, b.file, b.id), previousIndex(b.id)]
      ) || compareNatural(a.file.relPath, b.file.relPath)
  );

  for (const { file, entry, parsed, named, id } of planned) {
    const inherited = previous?.items[id];
    const fromVideo = mediaKindOf(file.fileName) === 'video';
    const baseExt = fromVideo ? 'jpg' : baseImageExtOf(file.fileName);
    const keyBase = `archive/${id}`;

    if (!file.width || !file.height) {
      warnings.push(`archive: could not measure "${file.relPath}"; using 1×1`);
    }

    // O que a pasta declara (sidecar) vence; senão vale o que o admin salvou.
    // O título tirado do nome do arquivo é só o último recurso (#91), e só
    // vale para item novo: o que já existe não é reescrito (#292).
    const title = entry?.title
      ? declaredOver(inherited?.title, entry.title)
      : inherited?.title || named.title || id;

    // Sem `alt`: o alt da imagem é sempre o título (#384). Sem `copies` (#696): o arquivo da pasta
    // regrava a imagem, e as cópias salvas seriam da anterior.
    items[id] = {
      id,
      key: keyBase,
      title,
      date: entry?.date ?? (parsed.date || inherited?.date || ''),
      ...(entry?.client || inherited?.client ? { client: entry?.client || inherited?.client } : {}),
      width: file.width || 1,
      height: file.height || 1,
      ext: baseExt,
      // Descrição e auxiliares só existem no admin (#417): a pasta não as declara, e o ingest
      // não pode apagá-las (mesma classe da #91).
      ...(inherited?.description ? { description: inherited.description } : {}),
      ...(inherited?.images?.length ? { images: inherited.images } : {}),
    };

    assets.push({
      source: file.relPath,
      key: `${keyBase}.${baseExt}`,
      action: fromVideo || extOf(file.fileName) !== baseExt ? 'encode' : 'copy',
    });
    for (const ext of DERIVATIVE_EXTS) {
      assets.push({ source: file.relPath, key: `${keyBase}.${ext}`, action: 'encode' });
    }
  }

  const ranked = planned.map(({ file, id }) => ({
    id,
    positions: [sidecarPosition(sidecar, file, id), previousIndex(id)],
  }));

  if (mode === 'merge' && previous) {
    // O que só o catálogo anterior tem fica na posição dele, não no fim (#408).
    for (const id of previous.order) {
      if (!items[id] && previous.items[id]) {
        items[id] = previous.items[id];
        ranked.push({ id, positions: [Number.POSITIVE_INFINITY, previousIndex(id)] });
      }
    }
  }

  // `sort` é estável: empates (só entre itens novos) mantêm a ordem natural de `planned`.
  const order = ranked
    .sort((a, b) => comparePositions(a.positions, b.positions))
    .map((entry) => entry.id);

  const nextObjectKeys = new Set(Object.values(items).flatMap(objectKeysForItem));
  const droppedKeys = previous
    ? previous.order
        .flatMap((id) => {
          const item = previous.items[id];
          return item ? objectKeysForItem(item) : [];
        })
        .filter((key) => !nextObjectKeys.has(key))
    : [];

  return {
    manifest: { version: 1, catalog: 'archive', order, items },
    assets,
    droppedKeys: [...new Set(droppedKeys)],
    removedItems: previous ? previous.order.filter((id) => !items[id]) : [],
    warnings,
  };
}
