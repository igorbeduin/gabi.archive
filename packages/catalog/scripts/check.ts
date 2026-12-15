#!/usr/bin/env node
/**
 * Validates the media database (ADR 010): documents parse, invariants hold and
 * every listing entry has the Showcase case and the media keys it points at.
 *
 * Usage: npm run db:check -- [--remote]
 *   Sem flag: confere o fixture dos testes (`packages/catalog/db/`) ou o `GABI_DB_DIR`.
 *   --remote: confere a cópia do R2 que o `db:pull` baixou (ou o `GABI_DB_DIR`) e faz HEAD em cada
 *   URL de mídia. Nunca confere o fixture contra o bucket: as chaves inventadas dele dariam 404
 *   falsos, e um fixture que passasse diria que o R2 está íntegro sem olhar para ele (#795).
 */
import { DB_DOCUMENT, type DirectoryCategory } from '../src/db-paths.ts';
import { crossDirectorySlugConflicts } from '../src/directory-slugs.ts';
import { getMediaBaseUrl, resolveMediaUrl } from '../src/resolve-url.ts';
import type { DirectoryManifest, ImageFormat, MediaCopy } from '../src/schemas.ts';
import {
  archiveFormatsOf,
  archiveKeyHasExt,
  colagensFallbackKey,
  colagensFormatsOf,
  imageFormatsOf,
  isArchiveVideoKey,
  isShowcaseMedia,
  migrateColagensBackground,
} from '../src/schemas.ts';
import {
  MIRROR_DIR,
  readMirrorArchive,
  readMirrorCases,
  readMirrorColagens,
  readMirrorDirectory,
  readMirrorIndex,
  readMirrorSiteConfig,
} from './lib/mirror.ts';
import { runQueue } from './lib/r2.ts';
import { assertPushSource, isFixtureDir, R2_COPY_DIR, reportR2Copy } from './lib/r2-copy.ts';

/** Os itens que passam em `test` e os que não passam, na ordem. */
function partition<T>(items: readonly T[], test: (item: T) => boolean): [T[], T[]] {
  return [items.filter(test), items.filter((item) => !test(item))];
}

const errors: string[] = [];
const warnings: string[] = [];

function fail(message: string): void {
  errors.push(message);
}

async function probe(urls: string[]): Promise<void> {
  const missing: string[] = [];
  await runQueue(urls, 8, async (url) => {
    try {
      const res = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(10000) });
      if (!res.ok) {
        missing.push(`${res.status} ${url}`);
      }
    } catch (err) {
      missing.push(`${err instanceof Error ? err.message : 'erro'} ${url}`);
    }
  });
  for (const entry of missing) {
    fail(`media inacessível: ${entry}`);
  }
}

/**
 * A pasta que o check lê. Sem `--remote`, o `GABI_DB_DIR` (o fixture, sem ele). Com `--remote`, o
 * `GABI_DB_DIR` que não é o fixture ou, sem ele, a cópia completa do R2 do `db:pull` (#795).
 */
function checkDir(remote: boolean): string {
  if (!remote) {
    return MIRROR_DIR;
  }
  if (process.env.GABI_DB_DIR) {
    if (isFixtureDir(MIRROR_DIR)) {
      throw new Error(
        `--remote não confere o fixture dos testes (${MIRROR_DIR}) contra o bucket: as chaves dele não existem no R2 (#795). A conferência do R2 é do dono: "npm run db:pull" e "npm run db:check -- --remote", sem GABI_DB_DIR.`
      );
    }
    return MIRROR_DIR;
  }
  try {
    reportR2Copy(assertPushSource(R2_COPY_DIR));
  } catch (error) {
    throw new Error(
      `--remote confere a cópia do R2 (${R2_COPY_DIR}), nunca o fixture dos testes (#795): o dono roda "npm run db:pull" antes. ${error instanceof Error ? error.message : String(error)}`
    );
  }
  return R2_COPY_DIR;
}

async function main(): Promise<void> {
  const remote = process.argv.includes('--remote');
  const dir = checkDir(remote);
  console.log(`db:check — banco em ${dir}`);

  const site = await readMirrorSiteConfig(dir);
  if (!site) {
    fail(`${DB_DOCUMENT.site} ausente no mirror`);
  }

  const archive = await readMirrorArchive(dir);
  if (!archive) {
    fail(`${DB_DOCUMENT.catalog('archive')} ausente no mirror`);
  }

  const cases = await readMirrorCases(dir);
  const mediaUrls = new Set<string>();
  // As cópias menores (#696) são parte da peça: a que falta no bucket quebra a imagem no site.
  const addCopies = (copies: readonly MediaCopy[] | undefined) => {
    for (const copy of copies ?? []) {
      mediaUrls.add(resolveMediaUrl(copy.key));
    }
  };

  for (const id of archive?.order || []) {
    const item = archive?.items[id];
    if (!item) {
      continue;
    }
    for (const image of [item, ...(item.images ?? [])]) {
      addCopies(image.copies);
    }
    // Vídeo (#814), principal ou auxiliar: a key é o objeto, com a extensão.
    const [videos, stills] = partition([item, ...(item.images ?? [])], ({ key }) =>
      isArchiveVideoKey(key)
    );
    for (const video of videos) {
      mediaUrls.add(resolveMediaUrl(video.key));
    }
    if (!isArchiveVideoKey(item.key) && archiveKeyHasExt(item.key)) {
      fail(
        `archive/${id}: a key "${item.key}" tem extensão; o acervo usa key sem extensão + campo "ext"`
      );
      // Upload do admin antigo: a key é o único objeto.
      mediaUrls.add(resolveMediaUrl(item.key));
      continue;
    }
    // A principal (se não é vídeo) e as auxiliares de imagem (#417, upload do admin): key sem
    // extensão, o fallback e só os derivados que cada uma declara (sem o campo: os dois do ingest).
    for (const image of stills) {
      for (const ext of [image.ext || 'jpg', ...archiveFormatsOf(image)]) {
        mediaUrls.add(resolveMediaUrl(`${image.key}.${ext}`));
      }
    }
  }

  const directories: Partial<Record<DirectoryCategory, DirectoryManifest>> = {};
  for (const category of ['branding', 'trabalhos'] as const) {
    const manifest = await readMirrorDirectory(category, dir);
    directories[category] = manifest ?? undefined;
    if (!manifest) {
      fail(`${DB_DOCUMENT.catalog(category)} ausente no mirror`);
      continue;
    }
    for (const id of manifest.order) {
      const item = manifest.items[id];
      if (!item) {
        continue;
      }
      if (!cases[item.slug]) {
        fail(`${category}/${id}: sem case em ${DB_DOCUMENT.showcase(item.slug)}`);
      }
      mediaUrls.add(resolveMediaUrl(item.hover.key));
    }
  }

  // Os dois manifestos dividem showcase/<slug>.json (#61).
  for (const slug of crossDirectorySlugConflicts(directories.branding, directories.trabalhos)) {
    fail(
      `slug "${slug}" em branding e trabalhos: as duas listagens gravam ${DB_DOCUMENT.showcase(slug)}`
    );
  }

  // O `background` antigo é uma peça (#34): o site, o admin e o `db.json` o contam assim (#795).
  const stored = await readMirrorColagens(dir);
  const colagens = stored && migrateColagensBackground(stored);
  if (!colagens) {
    fail(`${DB_DOCUMENT.catalog('colagens')} ausente no mirror`);
  } else {
    // O fallback e os derivados que o site pede como `<source>` (`colagensFormatsOf`, #192).
    const addStill = (piece: {
      key: string;
      ext?: string;
      formats?: ImageFormat[];
      copies?: MediaCopy[];
    }) => {
      addCopies(piece.copies);
      // O mesmo fallback que o site pede (#196): um stem com `ext: 'webp'` é `<stem>.webp`.
      mediaUrls.add(resolveMediaUrl(colagensFallbackKey(piece.key, piece.ext)));
      for (const derivative of colagensFormatsOf(piece)) {
        mediaUrls.add(resolveMediaUrl(`${piece.key}.${derivative}`));
      }
    };
    for (const id of colagens.order) {
      const item = colagens.items[id];
      if (item) {
        addStill(item);
      }
    }
  }

  for (const entry of Object.values(cases)) {
    const media = entry.media.filter(isShowcaseMedia);
    if (media.length === 0) {
      warnings.push(`case ${entry.slug}: sem mídia — a página abre vazia`);
    }
    for (const item of media) {
      if (item.type === 'image') {
        const base = item.src.replace(/\.[^/.]+$/, '');
        mediaUrls.add(resolveMediaUrl(item.src));
        for (const derivative of imageFormatsOf(item.formats)) {
          mediaUrls.add(resolveMediaUrl(`${base}.${derivative}`));
        }
      } else {
        mediaUrls.add(resolveMediaUrl(item.src));
      }
    }
  }

  const index = await readMirrorIndex(dir);
  if (!index) {
    warnings.push(`${DB_DOCUMENT.index} ausente — rode "npm run db:reindex"`);
  } else {
    if (index.catalogs.archive.count !== archive?.order.length) {
      warnings.push('db.json: contagem do acervo desatualizada — rode "npm run db:reindex"');
    }
    if (!index.catalogs.colagens) {
      warnings.push('db.json: catálogo de colagens fora do índice — rode "npm run db:reindex"');
    } else if (index.catalogs.colagens.count !== (colagens?.order.length ?? 0)) {
      warnings.push('db.json: contagem de colagens desatualizada — rode "npm run db:reindex"');
    }
    const indexed = new Set(index.projects.map((project) => project.slug));
    for (const slug of Object.keys(cases)) {
      if (!indexed.has(slug)) {
        warnings.push(`db.json: case "${slug}" fora do índice — rode "npm run db:reindex"`);
      }
    }
  }

  const base = getMediaBaseUrl();
  console.log(
    `db:check — acervo ${archive?.order.length ?? 0} peças, ${Object.keys(cases).length} cases, colagens ${colagens?.order.length ?? 0}, ${mediaUrls.size} objetos de mídia (${base})`
  );

  if (remote) {
    console.log('Verificando as URLs de mídia…');
    await probe([...mediaUrls]);
  }

  for (const warning of warnings) {
    console.warn(`  aviso: ${warning}`);
  }
  for (const error of errors) {
    console.error(`  erro: ${error}`);
  }

  if (errors.length > 0) {
    process.exit(1);
  }
  console.log('OK');
}

main().catch((err: unknown) => {
  console.error(`\nFalha no check: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
