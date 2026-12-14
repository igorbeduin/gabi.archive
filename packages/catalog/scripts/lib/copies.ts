import { createHash } from 'node:crypto';
import sharp, { type Sharp } from 'sharp';
import type { DbReader } from '../../src/db-client.ts';
import { DB_DOCUMENT } from '../../src/db-paths.ts';
import { parseSiteConfig } from '../../src/db-schemas.ts';
import { readPreviousState } from '../../src/ingest/previous-state.ts';
import { mediaObjectKeys } from '../../src/media-objects.ts';
import {
  archiveKeyHasExt,
  colagensFallbackKey,
  copyKeyOf,
  isArchiveVideoKey,
  MEDIA_COPY_MAX_WIDTH,
  type MediaCopy,
  parseArchiveManifest,
  parseColagensManifest,
} from '../../src/schemas.ts';
import { runQueue } from './r2.ts';

/**
 * Cópia única das mídias que já estão no bucket (#698): as peças do Acervo e das colagens sem
 * `copies` (#696) ganham cópias menores em WebP, geradas **do original** e gravadas em chaves
 * novas. O R2 é a única fonte: os documentos e os originais vêm do bucket, nunca do fixture.
 *
 * Simulação por padrão: sem `push`, nada é gravado. Com `push`, só chaves que não existem no bucket
 * e não estão em `mediaObjectKeys` do banco; o original e o resto do documento não mudam.
 *
 * A versão da chave é o começo do SHA-256 da própria cópia: a mesma imagem na mesma largura sempre
 * dá a mesma chave. Por isso uma execução interrompida retoma sem duplicar (a cópia que já está no
 * bucket, com os mesmos bytes, é aproveitada sem regravar), e uma cópia diferente nunca reusa a
 * chave, nem o cache `immutable`, de outra.
 */

/**
 * Larguras das cópias, em px (comentário de 02/12/2026 da #697). Degraus curtos, porque o navegador
 * escolhe pela média geométrica entre dois candidatos, e até perto do original: acima da maior
 * cópia o site entrega o WebP inteiro. Acima do último degrau fixo, a escada segue em degraus de
 * 1,5× (`copyWidths`).
 *
 * - Acervo: o celular pede de 408 a 720 px por peça; 480 fica logo acima de 408.
 * - Colagens: de 60 a 140 px no celular e até 381 px no desktop; 120/200/360/720 foi a escolha
 *   medida, e 1080/1620 seguem em degraus de 1,5×.
 */
export const COPY_WIDTHS = {
  archive: [480, 720, 1080, 1620],
  colagens: [120, 200, 360, 720, 1080, 1620],
} as const;

/** Fator dos degraus acima do último fixo (2430, 3645…). */
const COPY_STEP = 1.5;
/**
 * Uma cópia só vale se for ao menos 10% menor que o original: a que fica mais perto custa um
 * objeto a mais e quase não economiza bytes.
 */
const COPY_MAX_RATIO = 0.9;

/**
 * As larguras das cópias de um original com `originalWidth` px: a escada do catálogo, estendida em
 * degraus de 1,5×, só com as que ficam em até 90% do original (nunca uma maior ou igual a ele).
 */
export function copyWidths(catalog: CopyCatalog, originalWidth: number): number[] {
  const limit = Math.min(originalWidth * COPY_MAX_RATIO, MEDIA_COPY_MAX_WIDTH);
  const widths: number[] = [...COPY_WIDTHS[catalog]];
  let next = Math.round(widths[widths.length - 1] * COPY_STEP);
  while (next <= limit) {
    widths.push(next);
    next = Math.round(next * COPY_STEP);
  }
  return widths.filter((width) => width <= limit);
}

/** Mesma qualidade do WebP do ingest (`scripts/lib/media.ts`). */
const WEBP_QUALITY = 82;
/** Caracteres do SHA-256 (hex, dentro de `[a-z0-9]`) na versão da chave. */
const VERSION_LENGTH = 12;
/** Peças processadas ao mesmo tempo (download do original + codificação). */
const CONCURRENCY = 4;
/** Releituras do documento quando ele muda entre a leitura e a gravação. */
const WRITE_ATTEMPTS = 3;

export type CopyCatalog = 'archive' | 'colagens';

/** O bucket, visto pelo script. O CLI usa a URL pública e a API do R2; os testes, um falso. */
export type CopyBucket = {
  /** O texto de `catalogs/<caminho>`, ou `null` quando o documento não existe. */
  readDocument(documentPath: string): Promise<string | null>;
  writeDocument(documentPath: string, text: string): Promise<void>;
  /** Os bytes do objeto, ou `null` quando ele não existe. */
  readObject(key: string): Promise<Uint8Array | null>;
  /** O objeto existe (HEAD)? */
  hasObject(key: string): Promise<boolean>;
  putObject(key: string, body: Uint8Array, contentType: string): Promise<void>;
};

/** Uma peça a copiar: o item `id` do catálogo, ou o `background` legado das colagens. */
type Target = {
  catalog: CopyCatalog;
  id: string;
  background: boolean;
  /** A key da imagem, de onde sai o nome da cópia (`copyKeyOf`). */
  imageKey: string;
  /** O objeto original no bucket (o fallback que o site mostra). */
  original: string;
  /** Largura que o documento declara; o site ignora cópia que não seja menor que ela. */
  width: number;
  /** Como o documento descreve a imagem: a peça só recebe cópias se ainda for a mesma. */
  rawWidth: unknown;
  rawHeight: unknown;
  rawExt: unknown;
};

export type DoneCopy = { width: number; key: string; bytes: number; reused: boolean };
export type CopyDone = { catalog: CopyCatalog; id: string; copies: DoneCopy[] };
export type CopySkipped = { catalog: CopyCatalog; id: string; reason: string };
export type CopyFailed = { catalog: CopyCatalog; id: string; error: string };

export type CopyReport = {
  push: boolean;
  /** Peças com cópias (gravadas, aproveitadas ou, na simulação, a gravar) e no documento. */
  done: CopyDone[];
  skipped: CopySkipped[];
  failed: CopyFailed[];
  /** Bytes de cópias novas (gravados, ou a gravar na simulação). */
  bytes: number;
  /** Bytes das cópias que já estavam no bucket (execução anterior interrompida). */
  reusedBytes: number;
  /** Objetos novos gravados (na simulação, sempre 0). */
  written: number;
  /** Documentos gravados (`catalogs/…`). */
  documents: string[];
  /** A maior largura de original encontrada, em px (para ver até onde a escada chegou). */
  maxOriginalWidth: number;
};

export type CopyOptions = {
  push: boolean;
  only?: CopyCatalog;
  log?: (line: string) => void;
};

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function documentPath(catalog: CopyCatalog): string {
  return DB_DOCUMENT.catalog(catalog);
}

function parseCatalog(catalog: CopyCatalog, raw: unknown): void {
  if (catalog === 'archive') {
    parseArchiveManifest(raw);
  } else {
    parseColagensManifest(raw);
  }
}

type RawPiece = {
  key?: unknown;
  ext?: unknown;
  width?: unknown;
  height?: unknown;
  copies?: unknown;
  images?: unknown;
};
type RawCatalog = { items?: Record<string, RawPiece>; background?: RawPiece };

/** O motivo de pular a peça antes de baixar o original, ou `null` quando ela entra. */
function skipReason(catalog: CopyCatalog, piece: RawPiece): string | null {
  if (Array.isArray(piece.copies) && piece.copies.length > 0) {
    return 'já tem cópias';
  }
  if (catalog === 'archive' && isArchiveVideoKey(String(piece.key))) {
    // Cópia menor é de imagem (#696); o esquema recusa `copies` num vídeo (#814).
    return 'vídeo não tem cópia';
  }
  try {
    // A chave da peça admite cópia? (acento, por exemplo, não: o `copyKeyOf` lança.)
    copyKeyOf(String(piece.key), COPY_WIDTHS[catalog][0], '0');
    return null;
  } catch (err) {
    return `a key não admite cópia (${errorText(err)})`;
  }
}

/** O objeto original da peça no bucket: o fallback que o site mostra. */
function originalKey(catalog: CopyCatalog, imageKey: string, ext: string | undefined): string {
  if (catalog === 'colagens') {
    return colagensFallbackKey(imageKey, ext);
  }
  return archiveKeyHasExt(imageKey) ? imageKey : `${imageKey}.${ext ?? 'jpg'}`;
}

/** As peças sem cópia de um catálogo, e as puladas logo de cara. Lê o JSON já validado. */
function listTargets(
  catalog: CopyCatalog,
  raw: RawCatalog
): { targets: Target[]; skipped: CopySkipped[] } {
  const targets: Target[] = [];
  const skipped: CopySkipped[] = [];
  const pieces: [string, RawPiece, boolean][] = Object.entries(raw.items ?? {}).map(
    ([id, piece]) => [id, piece, false]
  );
  if (catalog === 'colagens' && raw.background) {
    pieces.push(['background', raw.background, true]);
  }
  for (const [id, piece, background] of pieces) {
    const reason = skipReason(catalog, piece);
    if (reason) {
      skipped.push({ catalog, id, reason });
      continue;
    }
    const imageKey = String(piece.key);
    const ext = typeof piece.ext === 'string' ? piece.ext : undefined;
    const original = originalKey(catalog, imageKey, ext);
    targets.push({
      catalog,
      id,
      background,
      imageKey,
      original,
      width: Number(piece.width),
      rawWidth: piece.width,
      rawHeight: piece.height,
      rawExt: piece.ext,
    });
  }
  return { targets, skipped };
}

/**
 * O original decodificado uma vez só, já na orientação do EXIF, e a largura real dele. Arquivo
 * truncado falha (`failOn: 'truncated'`), em vez de virar cópia com uma faixa cinza.
 */
async function decodeOriginal(bytes: Uint8Array): Promise<{ base: Sharp; width: number }> {
  const base = sharp(bytes, { failOn: 'truncated' }).rotate();
  const metadata = await sharp(bytes, { failOn: 'truncated' }).metadata();
  // A `metadata` é de antes da rotação: as orientações 5 a 8 trocam os eixos.
  const swap = typeof metadata.orientation === 'number' && metadata.orientation >= 5;
  const width = swap ? metadata.height : metadata.width;
  if (!width) {
    throw new Error('não foi possível ler a largura do original');
  }
  return { base, width };
}

/** WebP na largura pedida, a partir do original; a transparência (colagens) fica. */
function encodeCopy(base: Sharp, width: number): Promise<Buffer> {
  return base.clone().resize({ width }).webp({ quality: WEBP_QUALITY }).toBuffer();
}

function versionOf(body: Uint8Array): string {
  return createHash('sha256').update(body).digest('hex').slice(0, VERSION_LENGTH);
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return Buffer.from(a.buffer, a.byteOffset, a.byteLength).equals(
    Buffer.from(b.buffer, b.byteOffset, b.byteLength)
  );
}

type PlannedCopy = { width: number; key: string; body: Buffer; reused: boolean };

type PieceResult =
  | { kind: 'done'; copies: PlannedCopy[] }
  | { kind: 'skipped'; reason: string }
  | { kind: 'failed'; error: string };

/** O que vale para a execução inteira. */
type RunContext = {
  bucket: CopyBucket;
  push: boolean;
  /** Chaves que o banco usa (`mediaObjectKeys`) no começo da execução. */
  inUse: ReadonlySet<string>;
  /** Chaves de cópia já planejadas nesta execução, por outra peça. */
  claimed: Set<string>;
  report: CopyReport;
  log: (line: string) => void;
};

/**
 * Uma cópia: gera o WebP, monta a chave e confere que ela é nova. Devolve o motivo da colisão
 * quando a chave está em uso no banco ou no bucket com outros bytes.
 */
async function planCopy(
  ctx: RunContext,
  target: Target,
  base: Sharp,
  width: number
): Promise<PlannedCopy | string> {
  const body = await encodeCopy(base, width);
  const key = copyKeyOf(target.imageKey, width, versionOf(body));
  if (ctx.inUse.has(key)) {
    return `colisão: ${key} já é usada no banco`;
  }
  if (ctx.claimed.has(key)) {
    return `colisão: ${key} já é de outra peça nesta execução`;
  }
  // Reservada antes do primeiro `await`: outra peça da fila não pode planejar a mesma chave.
  ctx.claimed.add(key);
  if (!(await ctx.bucket.hasObject(key))) {
    return { width, key, body, reused: false };
  }
  const existing = await ctx.bucket.readObject(key);
  if (existing === null || !sameBytes(existing, body)) {
    return `colisão: ${key} já existe no bucket com outro conteúdo`;
  }
  return { width, key, body, reused: true };
}

/**
 * Gera e confere as cópias de uma peça. Toda chave é conferida antes de qualquer `put`: em uso no
 * banco, ou já no bucket com outros bytes, pula a peça inteira (nada pela metade). No bucket com os
 * mesmos bytes, é a cópia de uma execução que parou antes do documento: aproveita, sem regravar.
 */
async function copyPiece(ctx: RunContext, target: Target): Promise<PieceResult> {
  const original = await ctx.bucket.readObject(target.original);
  if (original === null) {
    return { kind: 'failed', error: `original ausente no bucket (${target.original})` };
  }
  const decoded = await decodeOriginal(original);
  ctx.report.maxOriginalWidth = Math.max(ctx.report.maxOriginalWidth, decoded.width);
  // O site só usa cópia menor que a largura do documento.
  const originalWidth = Math.min(decoded.width, target.width || Infinity);
  const widths = copyWidths(target.catalog, originalWidth);
  if (widths.length === 0) {
    return {
      kind: 'skipped',
      reason: `original de ${originalWidth} px: nenhuma cópia fica 10% menor que ele (a menor é de ${COPY_WIDTHS[target.catalog][0]} px)`,
    };
  }

  const planned: PlannedCopy[] = [];
  for (const width of widths) {
    const copy = await planCopy(ctx, target, decoded.base, width);
    if (typeof copy === 'string') {
      return { kind: 'skipped', reason: copy };
    }
    planned.push(copy);
  }
  if (ctx.push) {
    for (const copy of planned.filter((entry) => !entry.reused)) {
      await ctx.bucket.putObject(copy.key, copy.body, 'image/webp');
      ctx.report.written += 1;
    }
  }
  return { kind: 'done', copies: planned };
}

/** Todas as chaves que o banco usa hoje (`mediaObjectKeys`), lidas do bucket. */
async function keysInUse(bucket: CopyBucket): Promise<Set<string>> {
  const reader: DbReader = async (path) => {
    const text = await bucket.readDocument(path);
    return text === null ? null : (JSON.parse(text) as unknown);
  };
  const state = await readPreviousState(reader);
  const site = await reader(DB_DOCUMENT.site);
  return mediaObjectKeys({
    ...state,
    cases: Object.values(state.cases),
    ogImage: site == null ? undefined : parseSiteConfig(site).site.ogImage,
  });
}

function serialize(data: unknown): string {
  return `${JSON.stringify(data, null, 2)}\n`;
}

/**
 * Põe as cópias no JSON **cru** do documento (o schema descarta campo desconhecido, e o que vai ao
 * R2 é o documento como está, mais `copies`). Só na peça que ainda tem a mesma imagem e nenhuma
 * cópia: se o admin trocou ou apagou a peça no meio, ela fica de fora (e é relatada).
 */
function applyCopies(
  catalog: CopyCatalog,
  raw: RawCatalog,
  pieces: { target: Target; copies: MediaCopy[] }[]
): { applied: Target[]; dropped: { target: Target; reason: string }[] } {
  const applied: Target[] = [];
  const dropped: { target: Target; reason: string }[] = [];
  // As chaves que o documento de agora usa: uma cópia nova não pode ter virado de outra peça.
  const inUseNow =
    catalog === 'archive'
      ? mediaObjectKeys({ archive: parseArchiveManifest(raw) })
      : mediaObjectKeys({ colagens: parseColagensManifest(raw) });
  for (const { target, copies } of pieces) {
    const piece = target.background ? raw.background : raw.items?.[target.id];
    const same =
      piece &&
      piece.key === target.imageKey &&
      piece.width === target.rawWidth &&
      piece.height === target.rawHeight &&
      piece.ext === target.rawExt;
    if (!same) {
      dropped.push({ target, reason: 'a peça mudou ou saiu do documento durante a execução' });
      continue;
    }
    if (Array.isArray(piece.copies) && piece.copies.length > 0) {
      dropped.push({ target, reason: 'a peça ganhou cópias durante a execução' });
      continue;
    }
    const taken = copies.find((copy) => inUseNow.has(copy.key));
    if (taken) {
      dropped.push({ target, reason: `colisão: ${taken.key} passou a ser usada no banco` });
      continue;
    }
    piece.copies = copies;
    applied.push(target);
  }
  return { applied, dropped };
}

/**
 * Grava o documento com as cópias: relê o documento do bucket, aplica as cópias sobre **essa**
 * versão, valida e, logo antes do `put`, relê de novo; se mudou, recomeça (até `WRITE_ATTEMPTS`
 * vezes). A API do R2 que os CLIs usam não tem `put` condicional (o `onlyIf` do admin é do
 * binding): um save do admin que caia entre a última leitura e o `put` **se perde sem aviso**.
 * Por isso o `--push` roda com o admin fechado e 1 minuto depois do último save
 * (`docs/deploy/media-database.md`).
 */
async function writeCatalog(
  bucket: CopyBucket,
  catalog: CopyCatalog,
  pieces: { target: Target; copies: MediaCopy[] }[]
): Promise<{ applied: Target[]; dropped: { target: Target; reason: string }[] }> {
  const path = documentPath(catalog);
  for (let attempt = 1; attempt <= WRITE_ATTEMPTS; attempt += 1) {
    const base = await bucket.readDocument(path);
    if (base === null) {
      throw new Error(`${path} sumiu do bucket durante a execução`);
    }
    const raw = JSON.parse(base) as RawCatalog;
    const result = applyCopies(catalog, raw, pieces);
    if (result.applied.length === 0) {
      return result;
    }
    // O documento com as cópias continua no esquema (`isCopyKeyOf`, prefixo, larguras).
    parseCatalog(catalog, raw);
    const text = serialize(raw);
    if ((await bucket.readDocument(path)) !== base) {
      continue;
    }
    await bucket.writeDocument(path, text);
    return result;
  }
  throw new Error(
    `${path} mudou ${WRITE_ATTEMPTS} vezes durante a gravação: feche o admin e rode de novo (as cópias já gravadas são aproveitadas).`
  );
}

/** Comentário de 02/12/2026 da #697: o site não usa cópias das auxiliares; o script não as gera. */
function logAuxiliaries(raw: RawCatalog, log: (line: string) => void): void {
  const extra = Object.values(raw.items ?? {}).reduce(
    (sum, item) => sum + (Array.isArray(item.images) ? item.images.length : 0),
    0
  );
  if (extra > 0) {
    log(`  ${extra} imagens auxiliares ficam sem cópia (o site não as usa)`);
  }
}

type CopiedPiece = { target: Target; copies: PlannedCopy[] };

/** Processa uma peça e anota no relatório; devolve as cópias quando ela entra no documento. */
async function processPiece(ctx: RunContext, target: Target): Promise<CopiedPiece | null> {
  const name = `${target.catalog}/${target.id}`;
  let result: PieceResult;
  try {
    result = await copyPiece(ctx, target);
  } catch (err) {
    result = { kind: 'failed', error: errorText(err) };
  }
  if (result.kind === 'skipped') {
    ctx.report.skipped.push({ catalog: target.catalog, id: target.id, reason: result.reason });
    ctx.log(`  pulada ${name}: ${result.reason}`);
    return null;
  }
  if (result.kind === 'failed') {
    ctx.report.failed.push({ catalog: target.catalog, id: target.id, error: result.error });
    ctx.log(`  falha ${name}: ${result.error}`);
    return null;
  }
  const widths = result.copies.map((copy) => copy.width).join(', ');
  ctx.log(`  ${ctx.push ? 'copiada' : 'a copiar'} ${name}: ${widths} px`);
  return { target, copies: result.copies };
}

/** Anota no relatório as peças que entraram no documento (ou entrariam, na simulação). */
function recordDone(report: CopyReport, results: CopiedPiece[]): void {
  for (const { target, copies } of results) {
    for (const copy of copies) {
      if (copy.reused) {
        report.reusedBytes += copy.body.byteLength;
      } else {
        report.bytes += copy.body.byteLength;
      }
    }
    report.done.push({
      catalog: target.catalog,
      id: target.id,
      copies: copies.map(({ width, key, body, reused }) => ({
        width,
        key,
        bytes: body.byteLength,
        reused,
      })),
    });
  }
}

/** Um catálogo inteiro: lista, gera, grava as cópias e, com `push`, o documento. */
async function copyCatalog(ctx: RunContext, catalog: CopyCatalog): Promise<void> {
  const path = documentPath(catalog);
  const text = await ctx.bucket.readDocument(path);
  if (text === null) {
    ctx.log(`${path}: ausente no bucket, nada a fazer`);
    return;
  }
  const raw = JSON.parse(text) as RawCatalog;
  parseCatalog(catalog, raw);
  const { targets, skipped } = listTargets(catalog, raw);
  ctx.report.skipped.push(...skipped);
  ctx.log(`${path}: ${targets.length} peças sem cópia`);
  if (catalog === 'archive') {
    logAuxiliaries(raw, ctx.log);
  }

  const results: CopiedPiece[] = [];
  await runQueue(targets, CONCURRENCY, async (target) => {
    const copied = await processPiece(ctx, target);
    if (copied) {
      results.push(copied);
    }
  });
  // Ordem estável no documento e no relatório, qualquer que seja a ordem da fila.
  results.sort((a, b) => a.target.id.localeCompare(b.target.id));
  if (results.length === 0 || !ctx.push) {
    recordDone(ctx.report, results);
    return;
  }

  const pieces = results.map(({ target, copies }) => ({
    target,
    copies: copies.map(({ width, key }) => ({ width, key })),
  }));
  const written = await writeCatalog(ctx.bucket, catalog, pieces);
  for (const { target, reason } of written.dropped) {
    ctx.report.skipped.push({ catalog, id: target.id, reason });
    ctx.log(`  pulada ${catalog}/${target.id}: ${reason}`);
  }
  if (written.applied.length > 0) {
    ctx.report.documents.push(`catalogs/${path}`);
  }
  const applied = new Set(written.applied);
  recordDone(
    ctx.report,
    results.filter((entry) => applied.has(entry.target))
  );
}

export async function copyExistingMedia(
  bucket: CopyBucket,
  options: CopyOptions
): Promise<CopyReport> {
  const report: CopyReport = {
    push: options.push,
    done: [],
    skipped: [],
    failed: [],
    bytes: 0,
    reusedBytes: 0,
    written: 0,
    documents: [],
    maxOriginalWidth: 0,
  };
  const log = options.log ?? (() => {});
  const catalogs = options.only ? [options.only] : (['archive', 'colagens'] as const);
  let inUse: Set<string>;
  try {
    inUse = await keysInUse(bucket);
  } catch (err) {
    // Sem saber o que o banco usa, nenhuma chave é conferida: nada é gerado nem gravado.
    for (const catalog of catalogs) {
      report.failed.push({ catalog, id: '(banco)', error: errorText(err) });
    }
    return report;
  }
  const ctx: RunContext = { bucket, push: options.push, inUse, claimed: new Set(), report, log };
  for (const catalog of catalogs) {
    try {
      await copyCatalog(ctx, catalog);
    } catch (err) {
      // O relatório fica com o que já foi feito, e o catálogo seguinte roda.
      report.failed.push({ catalog, id: `(documento ${catalog})`, error: errorText(err) });
      log(`  falha no documento de ${catalog}: ${errorText(err)}`);
    }
  }
  return report;
}

/** O relatório para o terminal: feitas, puladas (com o motivo), falhas e bytes. */
export function formatReport(report: CopyReport): string {
  const kb = (bytes: number) => `${(bytes / 1024).toFixed(1)} KB`;
  const lines: string[] = [];
  const copies = report.done.reduce((sum, piece) => sum + piece.copies.length, 0);
  lines.push(
    report.push
      ? `Feitas: ${report.done.length} peças, ${copies} cópias (${report.written} objetos novos gravados).`
      : `Simulação: ${report.done.length} peças, ${copies} cópias a gravar. Nada foi gravado.`
  );
  for (const piece of report.done) {
    const list = piece.copies
      .map((copy) => `${copy.width} px ${kb(copy.bytes)}${copy.reused ? ' (já no bucket)' : ''}`)
      .join(', ');
    lines.push(`  ${piece.catalog}/${piece.id}: ${list}`);
  }
  lines.push(`Puladas: ${report.skipped.length}.`);
  for (const entry of report.skipped) {
    lines.push(`  ${entry.catalog}/${entry.id}: ${entry.reason}`);
  }
  lines.push(`Falhas: ${report.failed.length}.`);
  for (const entry of report.failed) {
    lines.push(`  ${entry.catalog}/${entry.id}: ${entry.error}`);
  }
  lines.push(`Maior original: ${report.maxOriginalWidth} px.`);
  lines.push(
    `Bytes: ${kb(report.bytes)} em cópias novas${report.reusedBytes ? `, ${kb(report.reusedBytes)} já no bucket` : ''}.`
  );
  if (report.documents.length > 0) {
    lines.push(`Documentos gravados: ${report.documents.join(', ')}.`);
  }
  return lines.join('\n');
}
