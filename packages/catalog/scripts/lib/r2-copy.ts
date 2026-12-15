import {
  existsSync,
  lstatSync,
  readdirSync,
  readFileSync,
  realpathSync,
  type Stats,
} from 'node:fs';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { DB_DOCUMENT, isSafeDbDocumentPath } from '../../src/db-paths.ts';
import { parseDatabaseIndex, parseSiteConfig } from '../../src/db-schemas.ts';
import {
  parseArchiveManifest,
  parseColagensManifest,
  parseDirectoryManifest,
  parseMusicManifest,
  parseShowcaseCase,
} from '../../src/schemas.ts';
import { MIRROR_DIR, mirrorPath } from './mirror.ts';

/**
 * A cópia do R2 (#476): a pasta, fora do git, onde o `db:pull` baixa o banco do bucket e de onde
 * o `db:push` e o `db:reindex -- --push` leem o que gravam no R2. É separada do fixture dos testes
 * (`packages/catalog/db/`, `MIRROR_DIR`), que tem texto inventado em cases reais e nunca vai ao
 * R2. Falha fechada: na dúvida sobre a pasta ou o documento, nada é lido nem gravado.
 */

const PACKAGE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

/** O fixture versionado, qualquer que seja o `GABI_DB_DIR`. */
export const FIXTURE_DIR = path.join(PACKAGE_DIR, 'db');

/** `GABI_R2_COPY_DIR` aponta para outra pasta (os testes usam pastas temporárias). */
export const R2_COPY_DIR = process.env.GABI_R2_COPY_DIR
  ? path.resolve(process.env.GABI_R2_COPY_DIR)
  : path.join(PACKAGE_DIR, '.r2-copy');

/**
 * A marca do `db:pull`: gravada no começo com `complete: false` (a pasta é dele) e no fim com
 * `complete: true`. Sem ela, ou com o pull pela metade, a pasta não é fonte para o push.
 */
export const R2_COPY_MARKER = '.r2-copy.json';

/** O caminho real, com links simbólicos resolvidos até onde a pasta existe. */
function realPath(target: string): string {
  const absolute = path.resolve(target);
  let existing = absolute;
  while (!existsSync(existing)) {
    const parent = path.dirname(existing);
    if (parent === existing) {
      return absolute;
    }
    existing = parent;
  }
  return path.join(realpathSync(existing), path.relative(existing, absolute));
}

/** `child` é `parent` ou fica dentro dele (caminhos já reais). */
function isInside(child: string, parent: string): boolean {
  const relative = path.relative(parent, child);
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

/** `a` e `b` são a mesma pasta, ou uma está dentro da outra. */
function overlaps(a: string, b: string): boolean {
  const ra = realPath(a);
  const rb = realPath(b);
  return isInside(ra, rb) || isInside(rb, ra);
}

/** `dir` é o fixture dos testes, fica dentro dele ou o contém (#795). */
export function isFixtureDir(dir: string): boolean {
  return overlaps(dir, FIXTURE_DIR);
}

/** A cópia do R2 não pode ser o fixture, nem conter ou ficar dentro dele ou do `GABI_DB_DIR`. */
export function assertR2CopyDir(dir: string): void {
  for (const fixture of new Set([FIXTURE_DIR, MIRROR_DIR])) {
    if (overlaps(dir, fixture)) {
      throw new Error(
        `a cópia do R2 (${dir}) não pode ser o fixture dos testes (${fixture}), nem conter ou ficar dentro dele (#476).`
      );
    }
  }
}

/**
 * O arquivo de um documento na cópia, para o `db:pull` gravar ou apagar. O `mirrorPath` só confere
 * o texto do caminho, e `writeFile`/`rm` seguem links: aqui a pasta-pai **real** (com os links
 * resolvidos) tem de ficar dentro da cópia e longe do fixture, e o próprio arquivo não pode ser um
 * link simbólico. Quem grava apaga o arquivo antes, o que também desfaz um hard link (#476).
 */
export function copyFilePath(dir: string, documentPath: string): string {
  const file = mirrorPath(documentPath, dir);
  const parent = realPath(path.dirname(file));
  if (!isInside(parent, realPath(dir))) {
    throw new Error(`${documentPath}: a pasta dele sai da cópia do R2 por um link (#476).`);
  }
  assertR2CopyDir(parent);
  let stat: Stats | undefined;
  try {
    stat = lstatSync(file);
  } catch {
    stat = undefined;
  }
  if (stat?.isSymbolicLink()) {
    throw new Error(`${documentPath}: é um link simbólico na cópia do R2; apague-o (#476).`);
  }
  return file;
}

/** Grava um documento na cópia: apaga o arquivo antes, para não escrever através de um hard link. */
export async function writeCopyJson(
  dir: string,
  documentPath: string,
  data: unknown
): Promise<void> {
  const file = copyFilePath(dir, documentPath);
  await rm(file, { force: true });
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
}

export async function removeCopyJson(dir: string, documentPath: string): Promise<void> {
  await rm(copyFilePath(dir, documentPath), { force: true });
}

/**
 * Nenhum link na cópia inteira: nem simbólico (uma pasta `showcase` apontando para o fixture faria
 * o `db:reindex -- --push` ler os cases dele), nem hard link (um arquivo do fixture com outro nome).
 */
function assertNoLinks(dir: string): void {
  const walk = (current: string) => {
    for (const entry of readdirSync(current)) {
      const file = path.join(current, entry);
      const stat = lstatSync(file);
      if (stat.isSymbolicLink()) {
        throw new Error(
          `${file}: link simbólico na cópia do R2; o push não lê através dele (#476).`
        );
      }
      if (stat.isDirectory()) {
        walk(file);
      } else if (stat.nlink > 1) {
        throw new Error(
          `${file}: hard link na cópia do R2; o push não lê um arquivo dividido (#476).`
        );
      }
    }
  };
  walk(dir);
}

/** Antes do `db:pull`: a pasta é nova, vazia ou já uma cópia do R2; nunca outra pasta com arquivos. */
export function assertPullTarget(dir: string): void {
  assertR2CopyDir(dir);
  if (
    existsSync(dir) &&
    readdirSync(dir).length > 0 &&
    !existsSync(path.join(dir, R2_COPY_MARKER))
  ) {
    throw new Error(
      `${dir} tem arquivos e não é uma cópia do R2 (falta ${R2_COPY_MARKER}): o db:pull não grava nela (#476).`
    );
  }
}

/**
 * `broken`: os documentos que o bucket tinha com JSON quebrado e o `db:pull` deixou fora da cópia.
 * Sem um deles (o manifesto de colagens ou a playlist, por exemplo), o `db:reindex -- --push`
 * publicaria um `db.json` sem aquele catálogo, calado.
 */
export type R2CopyMarker = { source: string; pulledAt: string; complete: true; broken: string[] };

/**
 * A origem de uma cópia que serve ao push: `https` e fora do loopback. Uma cópia baixada de
 * `localhost` (o servidor do fixture dos E2E, `localhost:4399`) ou por `http:` é o fixture de
 * novo, não o R2.
 */
export function isR2Source(source: string): boolean {
  if (/localhost|127\.0\.0\.1/i.test(source)) {
    return false;
  }
  let url: URL;
  try {
    url = new URL(source);
  } catch {
    return false;
  }
  const host = url.hostname.replace(/^\[|\]$/g, '');
  return url.protocol === 'https:' && !/^(127\.|0\.0\.0\.0$|::1$)/.test(host);
}

/** Uma cópia com mais que isto pode estar atrás de um save do admin: o push avisa. */
export const R2_COPY_MAX_AGE_MS = 6 * 60 * 60 * 1000;

/**
 * Antes de gravar no R2: só uma cópia que o `db:pull` terminou de baixar do R2. Com
 * `requireBrokenFixed` (o `db:reindex -- --push`, que lê a cópia inteira), também recusa enquanto
 * faltar na cópia um documento que o pull marcou como quebrado no bucket. A regra vale para
 * **qualquer** documento listado em `broken`, não só catálogos: um `site.json` ou um case
 * quebrado também bloqueia o reindex (falha fechada).
 */
export function assertPushSource(
  dir: string,
  options: { requireBrokenFixed?: boolean } = {}
): R2CopyMarker {
  assertR2CopyDir(dir);
  let marker: Partial<Record<keyof R2CopyMarker, unknown>> = {};
  try {
    marker = JSON.parse(readFileSync(path.join(dir, R2_COPY_MARKER), 'utf8'));
  } catch {
    marker = {};
  }
  if (marker?.complete !== true) {
    throw new Error(
      `${dir} não é uma cópia completa do R2 (${R2_COPY_MARKER} ausente ou de um db:pull que não terminou): rode "npm run db:pull" antes. O push só lê da cópia baixada do R2, nunca do fixture dos testes (#476).`
    );
  }
  const { source, pulledAt } = marker;
  if (
    typeof source !== 'string' ||
    typeof pulledAt !== 'string' ||
    Number.isNaN(Date.parse(pulledAt))
  ) {
    throw new Error(
      `${dir}: a marca ${R2_COPY_MARKER} não tem "source" e "pulledAt" válidos; rode "npm run db:pull" de novo (#476).`
    );
  }
  if (!isR2Source(source)) {
    throw new Error(
      `${dir}: a cópia veio de ${source}, que não é o R2 (só https, fora de localhost e 127.0.0.1); rode "npm run db:pull" contra o bucket (#476).`
    );
  }
  const broken = marker.broken ?? [];
  if (
    !Array.isArray(broken) ||
    !broken.every((entry) => typeof entry === 'string' && isSafeDbDocumentPath(entry))
  ) {
    throw new Error(
      `${dir}: a marca ${R2_COPY_MARKER} tem um "broken" inválido; rode "npm run db:pull" de novo (#476).`
    );
  }
  assertNoLinks(dir);
  if (options.requireBrokenFixed) {
    const missing = broken.filter((entry) => !existsSync(mirrorPath(entry, dir)));
    if (missing.length > 0) {
      throw new Error(
        `${dir}: a cópia do R2 não tem ${missing.join(', ')}, que o bucket tinha com JSON quebrado: o db.json sairia sem esse documento. Conserte-o no bucket (e rode "npm run db:pull" de novo) ou recrie-o na cópia antes de reindexar (#476).`
      );
    }
  }
  return { source, pulledAt, complete: true, broken };
}

/** Mostra de onde e de quando é a cópia, e avisa quando ela passou de 6 horas. */
export function reportR2Copy(marker: R2CopyMarker, now = Date.now()): void {
  console.log(`  cópia do R2: ${marker.source}, baixada em ${marker.pulledAt}`);
  const age = now - Date.parse(marker.pulledAt);
  if (age > R2_COPY_MAX_AGE_MS) {
    const hours = Math.floor(age / (60 * 60 * 1000));
    console.warn(
      `  aviso: a cópia tem ${hours} horas; se o admin salvou algo depois, rode "npm run db:pull" de novo antes de gravar.`
    );
  }
}

export async function writeR2CopyMarker(
  dir: string,
  source: string,
  complete: boolean,
  broken: string[] = []
): Promise<void> {
  await writeCopyJson(dir, R2_COPY_MARKER, {
    source,
    pulledAt: new Date().toISOString(),
    complete,
    broken,
  });
}

/**
 * Valida um documento pelo caminho dele. Caminho desconhecido falha: o push não grava o que não sabe
 * validar. Vai ao R2 o JSON da cópia, não o resultado do schema, que descarta campo desconhecido
 * (ver "mudança de formato em duas etapas" em `docs/deploy/media-database.md`).
 */
export function validateCopyDocument(documentPath: string, raw: unknown): void {
  if (!isSafeDbDocumentPath(documentPath)) {
    throw new Error(`caminho de documento inválido: ${documentPath}`);
  }
  if (documentPath === DB_DOCUMENT.index) {
    parseDatabaseIndex(raw);
    return;
  }
  if (documentPath === DB_DOCUMENT.site) {
    parseSiteConfig(raw);
    return;
  }
  if (documentPath === DB_DOCUMENT.catalog('archive')) {
    parseArchiveManifest(raw);
    return;
  }
  if (
    documentPath === DB_DOCUMENT.catalog('branding') ||
    documentPath === DB_DOCUMENT.catalog('trabalhos')
  ) {
    parseDirectoryManifest(raw);
    return;
  }
  if (documentPath === DB_DOCUMENT.catalog('colagens')) {
    parseColagensManifest(raw);
    return;
  }
  if (documentPath === DB_DOCUMENT.catalog('music')) {
    parseMusicManifest(raw);
    return;
  }
  const showcase = /^showcase\/([^/]+)\.json$/.exec(documentPath);
  if (showcase) {
    const parsed = parseShowcaseCase(raw);
    if (parsed.slug !== showcase[1]) {
      throw new Error(`${documentPath}: o slug do case é "${parsed.slug}", não "${showcase[1]}".`);
    }
    return;
  }
  throw new Error(`documento desconhecido: ${documentPath} (o push não sabe validá-lo).`);
}

/**
 * Só a **segunda camada**: a primeira é a pasta (o push lê só da cópia completa do `db:pull`, nunca
 * do fixture). Esta pega apenas um documento **idêntico** ao do fixture no mesmo caminho (alguém
 * copiou o fixture para a cópia); um fixture editado, ou em outro caminho, passa por ela. Se o R2
 * já tem esse conteúdo, recusar não perde nada.
 */
export function assertNotFixtureDocument(documentPath: string, data: unknown): void {
  const fixturePath = mirrorPath(documentPath, FIXTURE_DIR);
  if (!existsSync(fixturePath)) {
    return;
  }
  const fixture = JSON.parse(readFileSync(fixturePath, 'utf8')) as unknown;
  if (isDeepStrictEqual(fixture, data)) {
    throw new Error(
      `${documentPath} é igual ao fixture dos testes (packages/catalog/db/${documentPath}): não vai ao R2 (#476).`
    );
  }
}
