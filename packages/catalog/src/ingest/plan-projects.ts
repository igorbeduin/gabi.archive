import type { DirectoryCategory } from '../db-paths.ts';
import { crossDirectorySlugConflicts } from '../directory-slugs.ts';
import { localize } from '../locale.ts';
import {
  type DirectoryItem,
  type DirectoryManifest,
  isShowcaseMedia,
  pairsWithNext,
  type ShowcaseCase,
  type ShowcaseItem,
  type ShowcaseMediaItem,
  type ShowcaseTextItem,
} from '../schemas.ts';
import { declaredOver } from './inherit.ts';
import {
  baseImageExtOf,
  DERIVATIVE_EXTS,
  extOf,
  isSupportedMedia,
  mediaKindOf,
} from './media-kind.ts';
import { compareNatural, prettifyName, slugify, stripOrderPrefix, uniqueKey } from './names.ts';
import { comparePositions, previousPositions } from './order.ts';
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

type GalleryEntry = { file: SourceFile };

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
      declared.push({ file });
    }
    return declared;
  }

  const rest = files
    .filter((file) => file.relPath !== cover?.relPath)
    .sort((a, b) => compareNatural(a.relPath, b.relPath));

  // A folder with only a cover still needs one section, or the page is blank.
  return (rest.length ? rest : cover ? [cover] : []).map((file) => ({ file }));
}

/**
 * Os campos que só o admin escreve no item de `slug` nas listagens anteriores: o ano (#721) e a
 * cor da fonte no hover (#720). Cada um vem do primeiro item com o slug que o tem.
 */
function savedDirectoryFields(
  previous: ProjectPlanOptions['previous'],
  slug: string
): { year?: number; textColor?: string } {
  const saved: { year?: number; textColor?: string } = {};
  for (const category of CATEGORIES) {
    const manifest = previous?.[category];
    for (const item of Object.values(manifest?.items ?? {})) {
      if (item.slug !== slug) {
        continue;
      }
      if (saved.year === undefined && item.year !== undefined) {
        saved.year = item.year;
      }
      if (saved.textColor === undefined && item.textColor !== undefined) {
        saved.textColor = item.textColor;
      }
    }
  }
  return saved;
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
    const caseTitle = project.meta?.title
      ? declaredOver(saved?.title, project.meta.title)
      : saved?.title || prettifyName(rest) || rest;
    const title = localize(caseTitle, 'pt') || prettifyName(rest) || rest;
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
    // O ano (#721) e a cor da fonte (#720) só existem no admin: a pasta não os declara, e os do
    // item anterior com o mesmo slug (em qualquer das listagens: a pasta pode ter trocado de
    // categoria) continuam.
    const adminFields = savedDirectoryFields(previous, slug);
    items[category][slug] = {
      id: slug,
      slug,
      title,
      category,
      hover: {
        key: coverKey,
        ...(cover.width ? { width: cover.width } : {}),
        ...(cover.height ? { height: cover.height } : {}),
      },
      ...adminFields,
    };
    ordered[category].push({
      slug,
      position: project.meta?.order ?? prefixOrder ?? Number.POSITIVE_INFINITY,
      title,
    });

    // Sem `alt` nas mídias nem no hover: o alt é sempre o título do projeto (#384).
    const caseMedia: ShowcaseMediaItem[] = [];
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
      media: withSavedPairs(withSavedTexts(caseMedia, saved?.media), saved?.media, (pair) =>
        warnings.push(
          `${label}: par lado a lado ${pair} desfeito: as mídias não estão mais vizinhas`
        )
      ),
      videoPreview: coverKey,
    });
  }

  const manifests = {} as Record<DirectoryCategory, DirectoryManifest>;
  for (const category of CATEGORIES) {
    // Ordem (#408): o prefixo numérico ou o `order` do `projeto.json` vence; depois, a ordem
    // anterior (R2, arrumada no admin) para o que já existe; o que é novo vai para o fim, por
    // título. A pasta herda a posição do item anterior com o mesmo slug (o do admin tem id ≠ slug).
    const previousManifest = previous?.[category];
    const previousIndex = previousPositions({
      order: (previousManifest?.order ?? []).map((id) => previousManifest?.items[id]?.slug ?? id),
    });
    const sorted = [...ordered[category]].sort(
      (a, b) =>
        comparePositions(
          [a.position, previousIndex(a.slug)],
          [b.position, previousIndex(b.slug)]
        ) || compareNatural(a.title, b.title)
    );
    const ranked = sorted.map((entry) => ({
      id: entry.slug,
      positions: [entry.position, previousIndex(entry.slug)],
    }));
    const categoryItems = { ...items[category] };

    if (mode === 'merge' && previousManifest) {
      previousManifest.order.forEach((id, index) => {
        const kept = previousManifest.items[id];
        // Itens do admin têm id ≠ slug (`projeto-<ts>`): a pasta com o mesmo
        // slug substitui o item, em vez de duplicar o slug na listagem.
        if (!categoryItems[id] && kept && !acceptedSlugs.has(kept.slug)) {
          categoryItems[id] = kept;
          // Fica na posição dele, não no fim (#408).
          ranked.push({ id, positions: [Number.POSITIVE_INFINITY, index] });
        }
      });
    }

    // `sort` é estável: empates (só entre pastas novas) mantêm a ordem por título de `sorted`.
    const order = ranked
      .sort((a, b) => comparePositions(a.positions, b.positions))
      .map((entry) => entry.id);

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
        'antes de ingerir de novo.'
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

/**
 * Os pares lado a lado vêm do admin, não das pastas (#725): como os textos (`withSavedTexts`), o
 * ingest os devolve pela chave (`src`). O par salvo continua quando as duas mídias seguem vizinhas,
 * na mesma ordem, na lista nova; senão sai, e `onDropped` recebe "a + b" para o aviso. Nunca forma
 * três numa linha: o resultado passa no `ShowcaseCaseSchema`.
 */
export function withSavedPairs(
  media: ShowcaseItem[],
  saved: ShowcaseItem[] | undefined,
  onDropped: (pair: string) => void
): ShowcaseItem[] {
  const result = [...media];
  for (const [index, item] of (saved ?? []).entries()) {
    if (!pairsWithNext(saved ?? [], index) || item.type === 'text') {
      continue;
    }
    const partner = (saved ?? [])[index + 1] as ShowcaseMediaItem;
    const at = result.findIndex((entry) => entry.type !== 'text' && entry.src === item.src);
    const head = result[at];
    const next = result[at + 1];
    const kept =
      at >= 0 &&
      head.type !== 'text' &&
      next?.type !== 'text' &&
      next?.src === partner.src &&
      !pairsWithNext(result, at - 1) &&
      !pairsWithNext(result, at + 1);
    if (kept) {
      result[at] = { ...head, pairWithNext: true };
    } else {
      onDropped(`"${item.src}" + "${partner.src}"`);
    }
  }
  return result;
}
