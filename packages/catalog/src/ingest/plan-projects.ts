import type { DirectoryCategory } from '../db-paths.ts';
import { crossDirectorySlugConflicts } from '../directory-slugs.ts';
import { localize } from '../locale.ts';
import {
  type DirectoryItem,
  type DirectoryManifest,
  isShowcaseMedia,
  type ShowcaseCase,
  type ShowcaseItem,
  type ShowcaseMediaItem,
  type ShowcaseTextItem,
} from '../schemas.ts';
import { declaredOver, savedOrDerived } from './inherit.ts';
import {
  baseImageExtOf,
  DERIVATIVE_EXTS,
  extOf,
  isSupportedMedia,
  mediaKindOf,
} from './media-kind.ts';
import {
  compareNatural,
  isOpaqueName,
  prettifyName,
  slugify,
  stripOrderPrefix,
  uniqueKey,
} from './names.ts';
import type { PlannedAsset, ProjectMeta, SourceFile } from './types.ts';

/** One folder under `projetos/`. */
export type ProjectSource = {
  /** Path relative to the `projetos/` root, with `/` separators. */
  relPath: string;
  dirName: string;
  /** Set by the CLI when the folder sits under `branding/` or `trabalhos/`. */
  category?: DirectoryCategory;
  meta?: ProjectMeta;
  /** Read from `descricao.txt` / `description.txt` when there is no `projeto.json`. */
  description?: string;
  files: SourceFile[];
};

export type ProjectPlanOptions = {
  projects: ProjectSource[];
  /** Category of folders that do not declare one. */
  defaultCategory?: DirectoryCategory;
  previous?: Partial<Record<DirectoryCategory, DirectoryManifest>>;
  previousCases?: Record<string, ShowcaseCase>;
  /** `replace` publishes exactly the folders found; `merge` keeps the rest. */
  mode?: 'replace' | 'merge';
};

export type ProjectPlan = {
  manifests: Record<DirectoryCategory, DirectoryManifest>;
  cases: ShowcaseCase[];
  assets: PlannedAsset[];
  droppedKeys: string[];
  /**
   * Slugs listados antes (em `previous`) que saem das listagens: no `replace`,
   * os Cases sem pasta em `projetos/` (#46). O CLI exige `--allow-remove`.
   */
  removedCases: string[];
  warnings: string[];
};

const COVER_NAME = /^(capa|cover|hover|thumb|thumbnail|principal|main|destaque|00)([-_. ]|$)/i;

const CATEGORIES: readonly DirectoryCategory[] = ['branding', 'trabalhos'];

function pickCover(
  files: SourceFile[],
  meta: ProjectMeta | undefined,
  warnings: string[],
  label: string
) {
  const images = files.filter((file) => mediaKindOf(file.fileName) === 'image');
  if (images.length === 0) {
    return undefined;
  }
  if (meta?.cover) {
    const declared = files.find(
      (file) => file.fileName === meta.cover || file.relPath === meta.cover
    );
    if (!declared) {
      warnings.push(`${label}: cover "${meta.cover}" not found in the folder`);
    } else if (mediaKindOf(declared.fileName) !== 'image') {
      warnings.push(
        `${label}: cover "${meta.cover}" is not an image; the hover background is an <img> (item 7.7)`
      );
    } else {
      return declared;
    }
  }
  return images.find((file) => COVER_NAME.test(file.fileName)) || images[0];
}

type GalleryEntry = { file: SourceFile; alt?: string; fullWidth?: boolean };

function galleryFor(
  files: SourceFile[],
  cover: SourceFile | undefined,
  meta: ProjectMeta | undefined,
  warnings: string[],
  label: string
): GalleryEntry[] {
  if (meta?.media?.length) {
    const declared: GalleryEntry[] = [];
    for (const entry of meta.media) {
      const file = files.find((f) => f.fileName === entry.file || f.relPath === entry.file);
      if (!file) {
        warnings.push(`${label}: media "${entry.file}" not found in the folder`);
        continue;
      }
      declared.push({ file, alt: entry.alt, fullWidth: entry.fullWidth });
    }
    return declared;
  }

  const rest = files
    .filter((file) => file.relPath !== cover?.relPath)
    .sort((a, b) => compareNatural(a.relPath, b.relPath));

  // A folder with only a cover still needs one section, or the page is blank.
  return (rest.length ? rest : cover ? [cover] : []).map((file) => ({ file }));
}

function altFor(title: string, file: SourceFile, index: number): string {
  if (isOpaqueName(file.fileName)) {
    return `${title} — imagem ${index + 1}`;
  }
  return `${title} — ${prettifyName(file.fileName)}`;
}

/**
 * Turns the `projetos/` folders into the Branding / Trabalhos listings, one
 * Showcase case per folder, and the objects both need.
 */
export function planProjects(options: ProjectPlanOptions): ProjectPlan {
  const {
    projects,
    defaultCategory = 'branding',
    previous,
    previousCases,
    mode = 'replace',
  } = options;
  const warnings: string[] = [];
  const assets: PlannedAsset[] = [];
  const cases: ShowcaseCase[] = [];
  const takenSlugs = new Set<string>();
  /** Slugs das pastas publicadas (uma pasta pulada não substitui nada no merge). */
  const acceptedSlugs = new Set<string>();
  const items: Record<DirectoryCategory, Record<string, DirectoryItem>> = {
    branding: {},
    trabalhos: {},
  };
  const ordered: Record<DirectoryCategory, { slug: string; position: number; title: string }[]> = {
    branding: [],
    trabalhos: [],
  };
  /** Item salvo de cada slug nas listagens anteriores (ids do admin ≠ slug). */
  const previousItems = new Map<string, DirectoryItem>();
  for (const category of CATEGORIES) {
    for (const item of Object.values(previous?.[category]?.items ?? {})) {
      previousItems.set(item.slug, item);
    }
  }

  for (const project of projects) {
    const label = `projetos/${project.relPath}`;
    if (project.meta?.hidden) {
      continue;
    }

    const { order: prefixOrder, rest } = stripOrderPrefix(project.dirName);
    const slug = uniqueKey(slugify(project.meta?.slug || rest), takenSlugs);
    // Precedência (#91): o que a pasta declara vence; o que ela não declara
    // vem do Case salvo (R2, editado no admin); o nome da pasta é o último recurso.
    const saved = previousCases?.[slug];
    const savedItem = previousItems.get(slug);
    const caseTitle = project.meta?.title
      ? declaredOver(saved?.title, project.meta.title)
      : saved?.title || prettifyName(rest) || rest;
    const title = localize(caseTitle, 'pt') || prettifyName(rest) || rest;
    /** Títulos com que o ingest pode ter gerado os alts salvos (para reconhecê-los). */
    const derivedTitles = [
      saved && localize(saved.title, 'pt'),
      savedItem?.title,
      prettifyName(rest) || rest,
    ].filter((entry): entry is string => Boolean(entry));
    const category = project.meta?.category || project.category || defaultCategory;

    const media = project.files.filter((file) => isSupportedMedia(file.fileName));

    if (media.length === 0) {
      warnings.push(`${label}: no media file found; folder skipped`);
      continue;
    }

    const cover = pickCover(media, project.meta, warnings, label);
    if (!cover) {
      warnings.push(`${label}: no image to use as hover background; folder skipped`);
      continue;
    }

    const coverExt = baseImageExtOf(cover.fileName);
    const coverKey = `hover/${slug}.${coverExt}`;
    assets.push({
      source: cover.relPath,
      key: coverKey,
      action: extOf(cover.fileName) === coverExt ? 'copy' : 'encode',
    });
    for (const ext of DERIVATIVE_EXTS) {
      assets.push({ source: cover.relPath, key: `hover/${slug}.${ext}`, action: 'encode' });
    }

    acceptedSlugs.add(slug);
    items[category][slug] = {
      id: slug,
      slug,
      title,
      category,
      hover: {
        key: coverKey,
        ...(cover.width ? { width: cover.width } : {}),
        ...(cover.height ? { height: cover.height } : {}),
        alt: localize(
          savedOrDerived(
            savedItem?.hover.alt,
            derivedTitles.map((before) => `${before} — prévia`),
            `${title} — prévia`
          ),
          'pt'
        ),
      },
    };
    ordered[category].push({
      slug,
      position: project.meta?.order ?? prefixOrder ?? Number.POSITIVE_INFINITY,
      title,
    });

    const caseMedia: ShowcaseMediaItem[] = [];
    // A chave é posicional (`showcase/<slug>-NN`): é por ela que o alt salvo volta.
    const savedAlts = new Map(
      (saved?.media ?? []).filter(isShowcaseMedia).map((item) => [item.src, item.alt])
    );
    const gallery = galleryFor(media, cover, project.meta, warnings, label);
    gallery.forEach((entry, index) => {
      const kind = mediaKindOf(entry.file.fileName) || 'image';
      const position = String(index + 1).padStart(2, '0');
      const isStill = kind === 'image';
      const ext = isStill ? baseImageExtOf(entry.file.fileName) : extOf(entry.file.fileName);
      const key = `showcase/${slug}-${position}.${ext}`;

      assets.push({
        source: entry.file.relPath,
        key,
        action: extOf(entry.file.fileName) === ext ? 'copy' : 'encode',
      });
      if (isStill) {
        for (const derivative of DERIVATIVE_EXTS) {
          assets.push({
            source: entry.file.relPath,
            key: `showcase/${slug}-${position}.${derivative}`,
            action: 'encode',
          });
        }
      }

      caseMedia.push({
        type: kind,
        src: key,
        alt: entry.alt
          ? declaredOver(savedAlts.get(key), entry.alt)
          : savedOrDerived(
              savedAlts.get(key),
              derivedTitles.map((before) => altFor(before, entry.file, index)),
              altFor(title, entry.file, index)
            ),
        fullWidth: entry.fullWidth ?? true,
        ...(entry.file.width ? { width: entry.file.width } : {}),
        ...(entry.file.height ? { height: entry.file.height } : {}),
      });
    });

    const declaredDescription = project.meta?.description ?? project.description;
    const description =
      declaredDescription === undefined
        ? saved?.description
        : declaredOver(saved?.description, declaredDescription);
    cases.push({
      title: caseTitle,
      slug,
      category,
      ...(description ? { description } : {}),
      media: withSavedTexts(caseMedia, saved?.media),
      videoPreview: coverKey,
    });
  }

  const manifests = {} as Record<DirectoryCategory, DirectoryManifest>;
  for (const category of CATEGORIES) {
    // Both positions are Infinity for unnumbered folders, and subtracting
    // those gives NaN — which leaves the sort order undefined.
    const sorted = [...ordered[category]].sort((a, b) =>
      a.position === b.position ? compareNatural(a.title, b.title) : a.position - b.position
    );
    const order = sorted.map((entry) => entry.slug);
    const categoryItems = { ...items[category] };

    if (mode === 'merge' && previous?.[category]) {
      for (const id of previous[category].order) {
        const kept = previous[category].items[id];
        // Itens do admin têm id ≠ slug (`projeto-<ts>`): a pasta com o mesmo
        // slug substitui o item, em vez de duplicar o slug na listagem.
        if (!categoryItems[id] && kept && !acceptedSlugs.has(kept.slug)) {
          categoryItems[id] = previous[category].items[id];
          order.push(id);
        }
      }
    }

    manifests[category] = {
      version: 1,
      catalog: 'directory',
      category,
      order,
      items: categoryItems,
    };
  }

  // `takenSlugs` só cobre as pastas desta rodada; no merge, um item mantido de
  // uma listagem pode ter o slug de uma pasta que agora é da outra (#61).
  const conflicts = crossDirectorySlugConflicts(manifests.branding, manifests.trabalhos);
  if (conflicts.length > 0) {
    throw new Error(
      `slug nas duas listagens (Branding e Trabalhos dividem showcase/<slug>.json): ${conflicts.join(', ')}. ` +
        'Renomeie a pasta (ou "slug" no projeto.json), ou remova o projeto da outra listagem pelo admin ' +
        'e rode "npm run db:pull" antes de ingerir de novo.'
    );
  }

  // Cases são indexados por slug; `items` é indexado por id (≠ slug nos itens
  // criados no admin).
  const listedNow = new Set(
    CATEGORIES.flatMap((category) =>
      Object.values(manifests[category].items).map((item) => item.slug)
    )
  );

  if (mode === 'merge' && previousCases) {
    const publishedSlugs = new Set(cases.map((entry) => entry.slug));
    for (const [slug, entry] of Object.entries(previousCases)) {
      if (!publishedSlugs.has(slug) && listedNow.has(slug)) {
        cases.push(entry);
      }
    }
  }

  const nextKeys = new Set(assets.map((asset) => asset.key));
  const droppedKeys = new Set<string>();
  for (const category of CATEGORIES) {
    for (const id of previous?.[category]?.order || []) {
      const key = previous?.[category]?.items[id]?.hover.key;
      if (key && !nextKeys.has(key) && !(id in manifests[category].items)) {
        droppedKeys.add(key);
      }
    }
  }
  for (const entry of Object.values(previousCases || {})) {
    if (listedNow.has(entry.slug)) {
      continue;
    }
    for (const item of entry.media.filter(isShowcaseMedia)) {
      if (!nextKeys.has(item.src) && !/^(https?:|\/)/i.test(item.src)) {
        droppedKeys.add(item.src);
      }
    }
  }

  const removedCases = new Set<string>();
  for (const category of CATEGORIES) {
    for (const item of Object.values(previous?.[category]?.items ?? {})) {
      if (!listedNow.has(item.slug)) {
        removedCases.add(item.slug);
      }
    }
  }

  return {
    manifests,
    cases,
    assets,
    droppedKeys: [...droppedKeys],
    removedCases: [...removedCases].sort(),
    warnings,
  };
}

/**
 * Os blocos de texto vêm do admin, não das pastas (#348): o ingest os devolve depois da mesma chave
 * (`src`) que os precedia. As chaves do ingest são posicionais (`showcase/<slug>-NN`), então o
 * bloco fica depois da mesma posição, não necessariamente da mesma imagem, se a pasta mudar de
 * ordem. Bloco cuja chave de antes saiu vai para o fim; bloco no começo continua no começo. A
 * âncora é uma por chave: com a mesma chave repetida na lista, os blocos vão para a primeira.
 */
export function withSavedTexts(
  media: ShowcaseMediaItem[],
  saved: ShowcaseItem[] | undefined
): ShowcaseItem[] {
  const after = new Map<string | null, ShowcaseTextItem[]>();
  let anchor: string | null = null;
  for (const item of saved ?? []) {
    if (item.type === 'text') {
      after.set(anchor, [...(after.get(anchor) ?? []), item]);
    } else {
      anchor = item.src;
    }
  }
  if (after.size === 0) {
    return media;
  }
  const result: ShowcaseItem[] = [...(after.get(null) ?? [])];
  after.delete(null);
  for (const item of media) {
    result.push(item, ...(after.get(item.src) ?? []));
    after.delete(item.src);
  }
  for (const texts of after.values()) {
    result.push(...texts);
  }
  return result;
}
