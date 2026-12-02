#!/usr/bin/env node
/**
 * Ingests the designer's source folders into the media database (ADR 010).
 *
 *   projetos/<Projeto>/…  → one Branding (or Trabalhos) listing entry + one
 *                           Showcase page per folder
 *   archive/…             → the whole Acervo gallery
 *   colagens/…            → pieces for /colagens (`colagem12`, the sky, is a piece too)
 *
 * With `--push`, writes the objects and documents to R2. The local mirror
 * (`packages/catalog/db`, a versioned test fixture) is written only with
 * `--offline` or `GABI_DB_DIR` (#91).
 *
 * The previous state (titles and tooltips edited in the admin) is read
 * from R2 — the source of truth — not from the mirror (#46). `--offline`
 * reads the mirror instead and cannot be combined with `--push`.
 *
 * In `replace` mode, Cases listed today without a folder in `projetos/` leave
 * the listings, and Acervo/colagens items without a file in the folder leave
 * the catalog; `--push` refuses that unless `--allow-remove` is given.
 *
 * Usage:
 *   npm run db:ingest -- [--only=projetos|archive|colagens] [--mode=replace|merge]
 *                        [--category=branding|trabalhos] [--projetos=DIR]
 *                        [--archive=DIR] [--colagens=DIR] [--max-width=2400]
 *                        [--push] [--prune] [--allow-remove] [--offline]
 *                        [--out=DIR] [--dry-run] [--bucket=NAME]
 */
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { httpDbReader } from '../src/db-client.ts';
import { DB_DOCUMENT } from '../src/db-paths.ts';
import { parseSiteConfig } from '../src/db-schemas.ts';
import { buildDatabaseIndex } from '../src/ingest/build-index.ts';
import { mimeOf } from '../src/ingest/media-kind.ts';
import { planArchive } from '../src/ingest/plan-archive.ts';
import { planColagens } from '../src/ingest/plan-colagens.ts';
import { type ProjectSource, planProjects } from '../src/ingest/plan-projects.ts';
import { type PreviousState, readPreviousState } from '../src/ingest/previous-state.ts';
import { splitDroppedKeys } from '../src/ingest/prune-guard.ts';
import type { PlannedAsset } from '../src/ingest/types.ts';
import { type ProjectMeta, parseArchiveSidecar, parseProjectMeta } from '../src/ingest/types.ts';
import { getManifestBaseUrl } from '../src/resolve-url.ts';
import {
  DEFAULT_MAX_WIDTH,
  directoryExists,
  encodeObject,
  type ScannedFile,
  scanMedia,
} from './lib/media.ts';
import {
  listMirrorShowcaseSlugs,
  readMirrorArchive,
  readMirrorCases,
  readMirrorColagens,
  readMirrorDirectory,
  readMirrorMusic,
  readMirrorSiteConfig,
  removeMirrorJson,
  writeMirrorJson,
} from './lib/mirror.ts';
import {
  DOCUMENT_CACHE_CONTROL,
  deleteObject,
  describeTransport,
  putObject,
  resolveTarget,
  runQueue,
} from './lib/r2.ts';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

const META_FILES = ['projeto.json', 'project.json', 'meta.json'];
const DESCRIPTION_FILES = ['descricao.txt', 'descrição.txt', 'description.txt', 'README.md'];
const ARCHIVE_SIDECARS = ['archive.json', 'acervo.json', 'metadata.json'];
const GROUPING_DIRS = new Set(['branding', 'trabalhos']);

type Args = {
  only: 'projetos' | 'archive' | 'colagens' | 'both';
  mode: 'replace' | 'merge';
  category: 'branding' | 'trabalhos';
  projetosDir: string;
  archiveDir: string;
  colagensDir: string;
  maxWidth: number;
  push: boolean;
  prune: boolean;
  dryRun: boolean;
  allowRemove: boolean;
  offline: boolean;
  bucket?: string;
  /** Writes the planned objects to a folder instead of the bucket. */
  out?: string;
};

function flag(argv: string[], name: string): string | undefined {
  const prefix = `--${name}=`;
  const found = argv.find((arg) => arg.startsWith(prefix));
  return found?.slice(prefix.length);
}

function parseArgs(argv: string[]): Args {
  const only = flag(argv, 'only');
  const mode = flag(argv, 'mode');
  const category = flag(argv, 'category');
  const maxWidth = Number(flag(argv, 'max-width') || process.env.GABI_MAX_IMAGE_WIDTH);

  return {
    only: only === 'projetos' || only === 'archive' || only === 'colagens' ? only : 'both',
    mode: mode === 'merge' ? 'merge' : 'replace',
    category: category === 'trabalhos' ? 'trabalhos' : 'branding',
    projetosDir: path.resolve(
      flag(argv, 'projetos') || process.env.GABI_PROJETOS_DIR || path.join(REPO_ROOT, 'projetos')
    ),
    archiveDir: path.resolve(
      flag(argv, 'archive') || process.env.GABI_ARCHIVE_DIR || path.join(REPO_ROOT, 'archive')
    ),
    colagensDir: path.resolve(
      flag(argv, 'colagens') || process.env.GABI_COLAGENS_DIR || path.join(REPO_ROOT, 'colagens')
    ),
    maxWidth: Number.isFinite(maxWidth) && maxWidth > 0 ? maxWidth : DEFAULT_MAX_WIDTH,
    push: argv.includes('--push'),
    prune: argv.includes('--prune'),
    dryRun: argv.includes('--dry-run'),
    allowRemove: argv.includes('--allow-remove'),
    offline: argv.includes('--offline'),
    bucket: flag(argv, 'bucket'),
    out: flag(argv, 'out') ? path.resolve(flag(argv, 'out') as string) : undefined,
  };
}

async function readJsonIfPresent(dir: string, names: string[]): Promise<unknown | null> {
  for (const name of names) {
    try {
      return JSON.parse(await readFile(path.join(dir, name), 'utf8')) as unknown;
    } catch {
      // try the next candidate
    }
  }
  return null;
}

async function readDescription(dir: string): Promise<string | undefined> {
  for (const name of DESCRIPTION_FILES) {
    try {
      const raw = await readFile(path.join(dir, name), 'utf8');
      const paragraph = raw
        .replace(/^#.*$/gm, '')
        .split(/\n\s*\n/)
        .map((block) => block.replace(/\s+/g, ' ').trim())
        .find((block) => block.length > 0);
      if (paragraph) {
        return paragraph;
      }
    } catch {
      // try the next candidate
    }
  }
  return undefined;
}

async function readProjectMeta(dir: string, label: string): Promise<ProjectMeta | undefined> {
  const raw = await readJsonIfPresent(dir, META_FILES);
  if (!raw) {
    return undefined;
  }
  try {
    return parseProjectMeta(raw);
  } catch (err) {
    throw new Error(`${label}: invalid project metadata — ${errorText(err)}`);
  }
}

type CollectedProject = { source: ProjectSource; files: ScannedFile[] };

async function collectProjects(
  root: string,
  args: Args,
  category: 'branding' | 'trabalhos' | undefined,
  prefix: string
): Promise<CollectedProject[]> {
  const collected: CollectedProject[] = [];
  const entries = await readdir(root, { withFileTypes: true });

  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) {
      continue;
    }
    const absDir = path.join(root, entry.name);
    const relPath = prefix ? `${prefix}/${entry.name}` : entry.name;

    if (!category && GROUPING_DIRS.has(entry.name.toLowerCase())) {
      const grouped = entry.name.toLowerCase() as 'branding' | 'trabalhos';
      collected.push(...(await collectProjects(absDir, args, grouped, relPath)));
      continue;
    }

    const files = await scanMedia(absDir, {
      maxWidth: args.maxWidth,
      relativeTo: args.projetosDir,
    });
    collected.push({
      source: {
        relPath,
        dirName: entry.name,
        category,
        meta: await readProjectMeta(absDir, `projetos/${relPath}`),
        description: await readDescription(absDir),
        files,
      },
      files,
    });
  }

  return collected;
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

async function uploadAssets(
  assets: PlannedAsset[],
  byRelPath: Map<string, ScannedFile>,
  args: Args
): Promise<void> {
  const target = resolveTarget(args.bucket);
  console.log(`\nEnviando ${assets.length} objetos via ${describeTransport(target)}…`);

  await runQueue(
    assets,
    target.token ? 8 : 3,
    async (asset) => {
      const file = byRelPath.get(asset.source);
      if (!file) {
        throw new Error(`asset sem origem: ${asset.source}`);
      }
      const { body, contentType } = await encodeObject(file, asset.key, args.maxWidth);
      await putObject(target, asset.key, body, contentType);
    },
    (done, total, asset) => {
      console.log(`  [${done}/${total}] ${asset.key}`);
    }
  );
}

/**
 * Same encoding as the upload, written to disk. Useful to eyeball the
 * derivatives, and to run the whole pipeline without R2 credentials.
 */
async function writeAssets(
  assets: PlannedAsset[],
  byRelPath: Map<string, ScannedFile>,
  args: Args,
  out: string
): Promise<void> {
  console.log(`\nEscrevendo ${assets.length} objetos em ${out}…`);

  for (const asset of assets) {
    const file = byRelPath.get(asset.source);
    if (!file) {
      throw new Error(`asset sem origem: ${asset.source}`);
    }
    const { body } = await encodeObject(file, asset.key, args.maxWidth);
    const target = path.join(out, asset.key);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, body);
  }
  console.log(`  ${assets.length} objetos escritos`);
}

async function uploadDocuments(documents: [string, unknown][], args: Args): Promise<void> {
  const target = resolveTarget(args.bucket);
  for (const [documentPath, data] of documents) {
    const key = `catalogs/${documentPath}`;
    const body = new TextEncoder().encode(`${JSON.stringify(data, null, 2)}\n`);
    await putObject(target, key, body, mimeOf('json'), DOCUMENT_CACHE_CONTROL);
    console.log(`  documento ${key}`);
  }
}

/**
 * Lista o que sai do ar e, com `--push` sem `--allow-remove`, recusa: o admin é
 * o dono do ciclo de vida das mídias (#60), então a pasta local não tira nada
 * do ar sem confirmação (#46, #91).
 */
function guardRemovals(what: string, removed: string[], args: Args): void {
  if (removed.length === 0) {
    return;
  }
  console.log(`  ${what} que saem do ar (${removed.length}): ${removed.join(', ')}`);
  if (args.push && !args.allowRemove) {
    const list = `${removed.length} ${what} do ar (${removed.join(', ')})`;
    throw new Error(
      args.mode === 'merge'
        ? `o merge tiraria ${list}: confira os avisos, ou use --allow-remove para confirmar.`
        : `o replace tiraria ${list}. Use --mode=merge para mantê-los, ou --allow-remove para confirmar a remoção.`
    );
  }
}

async function readMirrorState(): Promise<PreviousState> {
  return {
    directories: {
      branding: (await readMirrorDirectory('branding')) || undefined,
      trabalhos: (await readMirrorDirectory('trabalhos')) || undefined,
    },
    cases: await readMirrorCases(),
    archive: (await readMirrorArchive()) || undefined,
    colagens: (await readMirrorColagens()) || undefined,
    // Como o caminho com rede (`readPreviousState`): sem ela, o `db.json` sai sem `catalogs.music` (#171).
    music: (await readMirrorMusic()) || undefined,
  };
}

/** O `ogImage` do `site.json` publicado: falha fechada, porque o `--prune` depende dele. */
async function readOgImage(args: Args): Promise<string | undefined> {
  const site = args.offline
    ? await readMirrorSiteConfig()
    : await httpDbReader()(DB_DOCUMENT.site).then((raw) =>
        raw == null ? null : parseSiteConfig(raw)
      );
  return site?.site.ogImage;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  if (args.offline && args.push) {
    throw new Error('--offline lê o mirror local, que pode estar atrás do R2; não use com --push.');
  }
  if (args.bucket && !args.offline && !process.env.PUBLIC_MEDIA_MANIFEST_BASE) {
    // O estado é lido pela URL pública do bucket padrão; publicar em outro
    // bucket partiria do estado errado.
    throw new Error(
      '--bucket exige PUBLIC_MEDIA_MANIFEST_BASE apontando para os catalogs/ desse bucket.'
    );
  }
  const warnings: string[] = [];
  const assets: PlannedAsset[] = [];
  const documents: [string, unknown][] = [];
  const droppedKeys: string[] = [];
  const byRelPath = new Map<string, ScannedFile>();

  console.log('Ingest do banco de mídia (ADR 010)');
  console.log(`  modo: ${args.mode}${args.dryRun ? ' (dry-run)' : ''}`);

  const doProjects = args.only === 'both' || args.only === 'projetos';
  const doArchive = args.only === 'both' || args.only === 'archive';
  const doColagens = args.only === 'colagens';

  // A cópia local é fixture versionada: só é escrita quando alguém pediu (#91).
  const writesMirror = args.offline || Boolean(process.env.GABI_DB_DIR);
  const previous = args.offline ? await readMirrorState() : await readPreviousState(httpDbReader());
  // O que o ingest vai publicar, sobre o estado atual: o db.json sai daqui,
  // não do mirror (#46).
  const next: PreviousState = { ...previous, directories: { ...previous.directories } };
  console.log(
    `  estado anterior: ${args.offline ? 'mirror local (--offline)' : `R2 (${getManifestBaseUrl()})`}`
  );

  if (doProjects) {
    if (!(await directoryExists(args.projetosDir))) {
      console.log(`  projetos: pasta ausente (${args.projetosDir}) — nada a fazer`);
    } else {
      const collected = await collectProjects(args.projetosDir, args, undefined, '');
      for (const { files } of collected) {
        for (const file of files) {
          byRelPath.set(file.relPath, file);
        }
      }

      const plan = planProjects({
        projects: collected.map((entry) => entry.source),
        defaultCategory: args.category,
        mode: args.mode,
        previous: previous.directories,
        previousCases: previous.cases,
      });

      next.directories = plan.manifests;
      next.cases = Object.fromEntries(plan.cases.map((entry) => [entry.slug, entry]));

      guardRemovals('Cases', plan.removedCases, args);

      warnings.push(...plan.warnings);
      assets.push(...plan.assets);
      droppedKeys.push(...plan.droppedKeys);
      documents.push([DB_DOCUMENT.catalog('branding'), plan.manifests.branding]);
      documents.push([DB_DOCUMENT.catalog('trabalhos'), plan.manifests.trabalhos]);
      for (const entry of plan.cases) {
        documents.push([DB_DOCUMENT.showcase(entry.slug), entry]);
      }

      const keptSlugs = new Set(plan.cases.map((entry) => entry.slug));
      for (const slug of writesMirror ? await listMirrorShowcaseSlugs() : []) {
        if (!keptSlugs.has(slug)) {
          if (!args.dryRun) {
            await removeMirrorJson(DB_DOCUMENT.showcase(slug));
          }
          console.log(`  case removido do mirror: ${slug}`);
        }
      }

      console.log(
        `  projetos: ${plan.manifests.branding.order.length} em branding, ${plan.manifests.trabalhos.order.length} em trabalhos`
      );
    }
  }

  if (doArchive) {
    if (!(await directoryExists(args.archiveDir))) {
      console.log(`  archive: pasta ausente (${args.archiveDir}) — nada a fazer`);
    } else {
      const files = await scanMedia(args.archiveDir, { maxWidth: args.maxWidth });
      for (const file of files) {
        byRelPath.set(file.relPath, file);
      }
      const sidecarRaw = await readJsonIfPresent(args.archiveDir, ARCHIVE_SIDECARS);
      const plan = planArchive({
        files,
        sidecar: sidecarRaw ? parseArchiveSidecar(sidecarRaw) : undefined,
        previous: previous.archive,
        mode: args.mode,
        // Os cases desta mesma ingestão (ou os do R2): prefixos conhecidos do título (#292).
        directories: next.directories,
      });
      guardRemovals('peças do Acervo', plan.removedItems, args);

      warnings.push(...plan.warnings);
      assets.push(...plan.assets);
      droppedKeys.push(...plan.droppedKeys);
      documents.push([DB_DOCUMENT.catalog('archive'), plan.manifest]);
      next.archive = plan.manifest;
      console.log(`  archive: ${plan.manifest.order.length} peças`);
    }
  }

  if (doColagens) {
    if (!(await directoryExists(args.colagensDir))) {
      console.log(`  colagens: pasta ausente (${args.colagensDir}) — nada a fazer`);
    } else {
      const files = await scanMedia(args.colagensDir, { maxWidth: args.maxWidth });
      for (const file of files) {
        byRelPath.set(file.relPath, file);
      }
      const plan = planColagens({
        files,
        previous: previous.colagens,
        mode: args.mode,
      });
      guardRemovals('colagens', plan.removedItems, args);

      warnings.push(...plan.warnings);
      assets.push(...plan.assets);
      droppedKeys.push(...plan.droppedKeys);
      documents.push([DB_DOCUMENT.catalog('colagens'), plan.manifest]);
      next.colagens = plan.manifest;
      console.log(`  colagens: ${plan.manifest.order.length} peças`);
    }
  }

  if (documents.length === 0) {
    console.log('\nNada ingerido. Confira os caminhos das pastas de origem.');
    return;
  }

  const { archive, colagens, music } = next;
  const { branding, trabalhos } = next.directories;
  if (!archive || !branding || !trabalhos) {
    throw new Error('o banco não tem um dos catálogos archive/branding/trabalhos');
  }
  const index = buildDatabaseIndex({
    archive,
    branding,
    trabalhos,
    colagens: colagens ?? { version: 1, catalog: 'colagens', order: [], items: {} },
    music,
    cases: Object.values(next.cases),
    generatedBy: 'db:ingest',
  });
  documents.push([DB_DOCUMENT.index, index]);
  console.log(
    `  índice: ${index.projects.length} cases, acervo ${index.catalogs.archive.count}, colagens ${index.catalogs.colagens?.count ?? 0}`
  );

  // O que sai de um catálogo e outro documento ainda cita fica (#696), como no prune do admin. Os
  // cases fora das listagens não entram: o ingest não lista o bucket (o admin, que lista, os protege).
  const { prune: toPrune, kept } = splitDroppedKeys(droppedKeys, {
    archive,
    colagens,
    music,
    directories: next.directories,
    cases: Object.values(next.cases),
    ogImage: await readOgImage(args),
  });
  if (kept.length > 0) {
    console.log(`  ficam no bucket, ainda em uso (${kept.length}): ${kept.join(', ')}`);
  }

  if (writesMirror && !args.dryRun) {
    for (const [documentPath, data] of documents) {
      await writeMirrorJson(documentPath, data);
    }
    console.log(`\nMirror atualizado: ${documents.length} documentos`);
  } else if (!writesMirror) {
    console.log('\nMirror local intocado (só com --offline ou GABI_DB_DIR).');
  }

  if (args.out && !args.dryRun) {
    await writeAssets(assets, byRelPath, args, args.out);
  }

  if (args.push && !args.dryRun) {
    await uploadAssets(assets, byRelPath, args);
    console.log('\nPublicando documentos…');
    await uploadDocuments(documents, args);

    if (args.prune && toPrune.length > 0) {
      const target = resolveTarget(args.bucket);
      console.log(`\nApagando ${toPrune.length} objetos órfãos…`);
      for (const key of toPrune) {
        await deleteObject(target, key);
        console.log(`  removido ${key}`);
      }
    }
  } else if (!args.out) {
    console.log(`\n${assets.length} objetos de mídia planejados (use --push para enviar).`);
    if (toPrune.length > 0) {
      console.log(`${toPrune.length} objetos ficam órfãos (use --push --prune para apagar).`);
    }
  }

  if (warnings.length > 0) {
    console.warn('\nAvisos:');
    for (const warning of warnings) {
      console.warn(`  - ${warning}`);
    }
  }
}

main().catch((err: unknown) => {
  console.error(`\nFalha no ingest: ${errorText(err)}`);
  process.exit(1);
});
