/**
 * Cópia do bucket de mídia entre contas (#681, épico #676): backup, plano, cópia e conferência.
 *
 * O caminho é sempre origem → backup local → destino:
 *
 * 1. `backup` lê a origem inteira (só leitura) para uma pasta local, com um `manifest.json` (chave,
 *    tamanho, etag, md5, sha256 e metadados de cada objeto) e um `SHA256SUMS` que o `sha256sum -c`
 *    confere sem este código. Cada download é conferido pelo tamanho e, quando o etag é um md5
 *    simples, pelo md5. No fim a origem é listada de novo: se mudou durante o backup, erro.
 * 2. `copy` confere os arquivos do backup contra o manifesto, compara com o destino e grava só o
 *    que falta ou mudou, e só com `--push` (invariante 3). Nunca apaga nada: o que sobra no destino
 *    vai para o relatório.
 * 3. `verify` relê o destino inteiro, baixa cada objeto e compara sha256, tamanho e metadados com o
 *    backup. Qualquer diferença, falta ou sobra termina com erro. Com a origem, confere também que
 *    ela não mudou desde o backup; com a URL pública, que o site recebe o objeto com os cabeçalhos
 *    certos e com CORS.
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  COPYABLE_HTTP_METADATA,
  compareKeys,
  type FetchedObject,
  getObject,
  type HttpMetadata,
  type ListedObject,
  listAllObjects,
  listByCursor,
  putObjectExact,
  type R2Endpoint,
} from './r2-objects.ts';

export const MANIFEST_FILE = 'manifest.json';
export const SHA256SUMS_FILE = 'SHA256SUMS';
const OBJECTS_DIR = 'objects';
/** Downloads e uploads em paralelo: pouco, para a máquina do dono (7,7 GiB de RAM). */
const CONCURRENCY = 4;

export type ManifestEntry = {
  key: string;
  size: number;
  /** O etag da origem. */
  etag: string;
  md5: string;
  sha256: string;
  httpMetadata: HttpMetadata;
  customMetadata: Record<string, string>;
  storageClass: string;
  lastModified: string | null;
};

export type BackupManifest = {
  version: 1;
  complete: true;
  source: { accountId: string; bucket: string };
  startedAt: string;
  finishedAt: string;
  objectCount: number;
  totalBytes: number;
  objects: ManifestEntry[];
};

export type Log = (line: string) => void;

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const md5 = (bytes: Uint8Array) => createHash('md5').update(bytes).digest('hex');

/** Etag de upload simples: o md5 dos bytes. O de upload em partes tem um `-N` no fim. */
export function isPlainMd5Etag(etag: string): boolean {
  return /^[0-9a-f]{32}$/i.test(etag);
}

/**
 * Chave segura para virar caminho no disco: sem segmento vazio, `.` ou `..`, sem barra invertida
 * nem caractere de controle. Uma chave assim no bucket é motivo para parar, não para adaptar.
 */
export function assertSafeKey(key: string): void {
  const segments = key.split('/');
  const bad =
    key === '' ||
    key.includes('\\') ||
    // biome-ignore lint/suspicious/noControlCharactersInRegex: é exatamente o que se recusa.
    /[\u0000-\u001f\u007f]/.test(key) ||
    segments.some((segment) => segment === '' || segment === '.' || segment === '..');
  if (bad) {
    throw new Error(`chave que não vira caminho seguro no disco: ${JSON.stringify(key)}`);
  }
}

export function objectPath(backupDir: string, key: string): string {
  assertSafeKey(key);
  const root = path.resolve(backupDir, OBJECTS_DIR);
  const file = path.resolve(root, ...key.split('/'));
  if (!file.startsWith(root + path.sep)) {
    throw new Error(`chave fora da pasta do backup: ${JSON.stringify(key)}`);
  }
  return file;
}

async function writeAtomic(file: string, data: Uint8Array | string): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.part`;
  await writeFile(tmp, data);
  await rename(tmp, file);
}

/** Roda `worker` em cada item com no máximo `limit` ao mesmo tempo; o primeiro erro para tudo. */
async function pool<T>(items: T[], limit: number, worker: (item: T) => Promise<void>) {
  let next = 0;
  let failed = false;
  const loop = async () => {
    while (!failed && next < items.length) {
      const item = items[next++];
      try {
        await worker(item);
      } catch (error) {
        failed = true;
        throw error;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) || 1 }, loop));
}

function sameMap(a: Record<string, string>, b: Record<string, string>): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].every((key) => a[key] === b[key]);
}

function describeMapDiff(
  label: string,
  expected: Record<string, string>,
  actual: Record<string, string>
): string[] {
  const keys = [...new Set([...Object.keys(expected), ...Object.keys(actual)])].sort();
  return keys
    .filter((key) => expected[key] !== actual[key])
    .map(
      (key) =>
        `${label}.${key}: esperado ${JSON.stringify(expected[key])}, veio ${JSON.stringify(actual[key])}`
    );
}

/** O que a origem tem e a cópia não sabe gravar (só `contentType` e `cacheControl`, sem custom). */
export function unsupportedMetadata(entry: ManifestEntry): string[] {
  const extra = Object.keys(entry.httpMetadata).filter(
    (name) => !(COPYABLE_HTTP_METADATA as readonly string[]).includes(name)
  );
  const custom = Object.keys(entry.customMetadata).map((name) => `custom_metadata.${name}`);
  const storage = entry.storageClass === 'Standard' ? [] : [`storage_class ${entry.storageClass}`];
  return [...extra.map((name) => `http_metadata.${name}`), ...custom, ...storage];
}

/**
 * `contentType` e `cacheControl` em todo objeto (`media-database.md`, "Cache-Control por tipo de
 * objeto"). Sem eles na lista, a cópia não teria como provar que o destino ficou igual: se a API
 * não os devolver, o backup para aqui em vez de copiar mídia sem cabeçalho.
 */
export function missingRequiredMetadata(objects: ListedObject[]): string[] {
  return objects
    .filter((object) => COPYABLE_HTTP_METADATA.some((name) => !object.httpMetadata[name]))
    .map((object) => object.key);
}

/**
 * Os cabeçalhos do Get Object contra o `http_metadata` da lista. Só compara o que veio: a página
 * não diz quais cabeçalhos vêm, e um ausente não prova nada.
 */
export function headerMismatch(fetched: FetchedObject, httpMetadata: HttpMetadata): string[] {
  const reasons: string[] = [];
  if (fetched.contentType !== null && fetched.contentType !== httpMetadata.contentType) {
    reasons.push(`Content-Type do Get Object ${fetched.contentType} ≠ ${httpMetadata.contentType}`);
  }
  if (fetched.cacheControl !== null && fetched.cacheControl !== httpMetadata.cacheControl) {
    reasons.push(
      `Cache-Control do Get Object ${fetched.cacheControl} ≠ ${httpMetadata.cacheControl}`
    );
  }
  return reasons;
}

/** Compara a lista da origem de antes e de depois do backup. */
function listingDrift(before: ListedObject[], after: ListedObject[]): string[] {
  const index = new Map(after.map((object) => [object.key, object]));
  const drift: string[] = [];
  for (const object of before) {
    const now = index.get(object.key);
    if (!now) {
      drift.push(`saiu: ${JSON.stringify(object.key)}`);
      continue;
    }
    index.delete(object.key);
    if (
      now.etag !== object.etag ||
      now.size !== object.size ||
      !sameMap(now.httpMetadata, object.httpMetadata)
    ) {
      drift.push(`mudou: ${JSON.stringify(object.key)}`);
    }
  }
  for (const key of index.keys()) {
    drift.push(`entrou: ${JSON.stringify(key)}`);
  }
  return drift;
}

/** Baixa um objeto, confere tamanho, md5 e cabeçalhos, e o grava no backup. */
async function backupObject(
  source: R2Endpoint,
  backupDir: string,
  object: ListedObject
): Promise<ManifestEntry> {
  const fetched = await getObject(source, object.key, object.size);
  const { bytes } = fetched;
  if (bytes.byteLength !== object.size) {
    throw new Error(
      `"${object.key}": baixou ${bytes.byteLength} bytes, a lista diz ${object.size}`
    );
  }
  const digest = md5(bytes);
  if (isPlainMd5Etag(object.etag) && digest !== object.etag.toLowerCase()) {
    throw new Error(`"${object.key}": md5 ${digest} não bate com o etag ${object.etag}`);
  }
  const headers = headerMismatch(fetched, object.httpMetadata);
  if (headers.length > 0) {
    throw new Error(`"${object.key}": ${headers.join('; ')}`);
  }
  await writeAtomic(objectPath(backupDir, object.key), bytes);
  return {
    key: object.key,
    size: object.size,
    etag: object.etag,
    md5: digest,
    sha256: sha256(bytes),
    httpMetadata: object.httpMetadata,
    customMetadata: object.customMetadata,
    storageClass: object.storageClass,
    lastModified: object.lastModified,
  };
}

/**
 * Backup completo da origem em `backupDir` (pasta nova ou vazia). Só lê a origem.
 */
export async function backupBucket(
  source: R2Endpoint,
  backupDir: string,
  log: Log
): Promise<BackupManifest> {
  const startedAt = new Date().toISOString();
  log(`Listando ${source.bucket} (conta ${source.accountId}) pelos dois caminhos de paginação…`);
  const listed = await listAllObjects(source);
  log(`${listed.length} objetos, ${listed.reduce((sum, object) => sum + object.size, 0)} bytes.`);
  for (const object of listed) {
    assertSafeKey(object.key);
    if (object.ssec) {
      throw new Error(`"${object.key}" usa chave de cifra do cliente (SSE-C): a cópia não lê`);
    }
  }
  const withoutMetadata = missingRequiredMetadata(listed);
  if (withoutMetadata.length > 0) {
    throw new Error(
      `objetos sem contentType ou cacheControl na lista (nada foi baixado):\n  ${withoutMetadata.slice(0, 50).join('\n  ')}`
    );
  }

  const entries = new Map<string, ManifestEntry>();
  let done = 0;
  await pool(listed, CONCURRENCY, async (object) => {
    const entry = await backupObject(source, backupDir, object);
    entries.set(entry.key, entry);
    done += 1;
    if (done % 25 === 0 || done === listed.length) {
      log(`  ${done}/${listed.length}`);
    }
  });

  // A origem não pode ter mudado no meio: um objeto salvo durante o backup ficaria de fora.
  const after = await listByCursor(source);
  const drift = listingDrift(listed, after);
  if (drift.length > 0) {
    throw new Error(
      `a origem mudou durante o backup (alguém salvou no painel?):\n  ${drift.join('\n  ')}`
    );
  }

  const objects = [...entries.values()].sort((a, b) => compareKeys(a.key, b.key));
  const manifest: BackupManifest = {
    version: 1,
    complete: true,
    source: { accountId: source.accountId, bucket: source.bucket },
    startedAt,
    finishedAt: new Date().toISOString(),
    objectCount: objects.length,
    totalBytes: objects.reduce((sum, entry) => sum + entry.size, 0),
    objects,
  };
  const sums = objects.map((entry) => `${entry.sha256}  ${OBJECTS_DIR}/${entry.key}`).join('\n');
  await writeAtomic(path.join(backupDir, SHA256SUMS_FILE), `${sums}\n`);
  // O manifesto por último: sem ele (ou sem `complete`), o backup não serve para a cópia.
  await writeAtomic(path.join(backupDir, MANIFEST_FILE), `${JSON.stringify(manifest, null, 2)}\n`);
  return manifest;
}

/**
 * Lê o backup e confere cada arquivo contra o manifesto (tamanho e sha256): um backup corrompido
 * no disco nunca chega ao destino.
 */
export async function loadBackup(backupDir: string): Promise<BackupManifest> {
  const raw = JSON.parse(await readFile(path.join(backupDir, MANIFEST_FILE), 'utf8')) as unknown;
  const manifest = raw as BackupManifest;
  if (
    typeof raw !== 'object' ||
    raw === null ||
    manifest.version !== 1 ||
    manifest.complete !== true ||
    !Array.isArray(manifest.objects) ||
    manifest.objects.length !== manifest.objectCount
  ) {
    throw new Error(`${MANIFEST_FILE} de ${backupDir} incompleto ou de outra versão`);
  }
  for (const entry of manifest.objects) {
    const bytes = await readFile(objectPath(backupDir, entry.key));
    if (bytes.byteLength !== entry.size || sha256(bytes) !== entry.sha256) {
      throw new Error(`arquivo do backup não bate com o manifesto: ${entry.key}`);
    }
  }
  return manifest;
}

export type CopyPlan = {
  missing: string[];
  /** `destinationModified`: quando o destino gravou o objeto (para não regravar edição nova). */
  changed: { key: string; reasons: string[]; destinationModified: string | null }[];
  equal: string[];
  /** No destino e fora do backup: nunca apagados, só relatados. */
  extra: string[];
};

/** O que o destino precisa receber. "Igual" exige tamanho, md5 (etag) e metadados iguais. */
export function planCopy(manifest: BackupManifest, destination: ListedObject[]): CopyPlan {
  const index = new Map(destination.map((object) => [object.key, object]));
  const plan: CopyPlan = { missing: [], changed: [], equal: [], extra: [] };
  for (const entry of manifest.objects) {
    const current = index.get(entry.key);
    index.delete(entry.key);
    if (!current) {
      plan.missing.push(entry.key);
      continue;
    }
    const reasons: string[] = [];
    if (current.size !== entry.size) {
      reasons.push(`tamanho ${current.size} ≠ ${entry.size}`);
    }
    if (current.etag.toLowerCase() !== entry.md5) {
      reasons.push('conteúdo (etag ≠ md5 do backup)');
    }
    if (!sameMap(current.httpMetadata, entry.httpMetadata)) {
      reasons.push(...describeMapDiff('http_metadata', entry.httpMetadata, current.httpMetadata));
    }
    if (!sameMap(current.customMetadata, entry.customMetadata)) {
      reasons.push('custom_metadata');
    }
    if (reasons.length > 0) {
      plan.changed.push({ key: entry.key, reasons, destinationModified: current.lastModified });
    } else {
      plan.equal.push(entry.key);
    }
  }
  plan.extra = [...index.keys()].sort(compareKeys);
  return plan;
}

export function assertDistinctEndpoints(manifest: BackupManifest, destination: R2Endpoint): void {
  if (
    manifest.source.accountId === destination.accountId &&
    manifest.source.bucket === destination.bucket
  ) {
    throw new Error('o destino é o próprio bucket de origem do backup: a cópia recusa');
  }
}

export type CopyResult = { plan: CopyPlan; written: string[] };

const CLOCK_MARGIN_MS = 5 * 60_000;

/**
 * Objetos que o destino gravou depois do início do backup: edição feita no painel novo depois dele.
 * Regravá-los com o backup apagaria esse trabalho (invariante 3). Falha fechada: sem data legível
 * do destino (ou do backup), não dá para saber, e o objeto entra na lista como se fosse mais novo.
 */
export function newerInDestination(plan: CopyPlan, manifest: BackupManifest): string[] {
  // A margem cobre um relógio adiantado na máquina do dono: o `last_modified` vem do R2.
  const backupStart = Date.parse(manifest.startedAt) - CLOCK_MARGIN_MS;
  return plan.changed
    .filter((item) => {
      const modified =
        item.destinationModified === null ? Number.NaN : Date.parse(item.destinationModified);
      return !Number.isFinite(backupStart) || !Number.isFinite(modified) || modified > backupStart;
    })
    .map((item) => item.key);
}

/**
 * Copia do backup para o destino o que falta ou mudou. Sem `push`, só calcula o plano e não grava
 * nada (invariante 3). Nunca apaga.
 */
export async function copyToDestination(
  backupDir: string,
  manifest: BackupManifest,
  destination: R2Endpoint,
  options: { push: boolean; overwriteNewer?: boolean; log: Log }
): Promise<CopyResult> {
  assertDistinctEndpoints(manifest, destination);
  const unsupported = manifest.objects
    .map((entry) => ({ key: entry.key, fields: unsupportedMetadata(entry) }))
    .filter((item) => item.fields.length > 0);
  if (unsupported.length > 0) {
    throw new Error(
      `objetos com metadados que a cópia não sabe gravar (nada foi gravado):\n  ${unsupported
        .map((item) => `${item.key}: ${item.fields.join(', ')}`)
        .join('\n  ')}`
    );
  }
  const plan = planCopy(manifest, await listAllObjects(destination));
  const toWrite = [...plan.missing, ...plan.changed.map((item) => item.key)].sort(compareKeys);
  if (!options.push || toWrite.length === 0) {
    return { plan, written: [] };
  }
  const newer = newerInDestination(plan, manifest);
  if (newer.length > 0 && !options.overwriteNewer) {
    throw new Error(
      `o destino tem objetos gravados depois do backup (ou sem data legível), e a cópia os regravaria com a versão antiga (nada foi gravado):\n  ${newer
        .slice(0, 50)
        .map((key) => JSON.stringify(key))
        .join('\n  ')}`
    );
  }
  const byKey = new Map(manifest.objects.map((entry) => [entry.key, entry]));
  const written: string[] = [];
  await pool(toWrite, CONCURRENCY, async (key) => {
    const entry = byKey.get(key);
    if (!entry) {
      throw new Error(`"${key}" fora do manifesto`);
    }
    const bytes = new Uint8Array(await readFile(objectPath(backupDir, key)));
    if (sha256(bytes) !== entry.sha256) {
      throw new Error(`arquivo do backup mudou depois da conferência: ${key}`);
    }
    await putObjectExact(destination, key, bytes, entry.httpMetadata);
    written.push(key);
    if (written.length % 25 === 0 || written.length === toWrite.length) {
      options.log(`  ${written.length}/${toWrite.length}`);
    }
  });
  return { plan, written: written.sort(compareKeys) };
}

export type VerifyReport = {
  ok: boolean;
  checkedAt: string;
  destination: { accountId: string; bucket: string };
  objectCount: number;
  totalBytes: number;
  /** Faltam no destino. */
  missing: string[];
  /** Tamanho, metadados ou bytes diferentes. */
  mismatched: { key: string; reasons: string[] }[];
  /** Sobram no destino (não apagados). */
  extra: string[];
  /** A origem mudou desde o backup (só com a origem). */
  sourceDrift: string[] | null;
  /** Problemas na URL pública (só com `publicBase`). */
  publicProblems: { key: string; reasons: string[] }[] | null;
};

/** O que a URL pública devolve para um objeto: status e cabeçalhos que importam ao site. */
async function checkPublic(base: string, entry: ManifestEntry, origin: string): Promise<string[]> {
  const url = `${base.replace(/\/$/, '')}/${entry.key.split('/').map(encodeURIComponent).join('/')}`;
  const res = await fetch(url, { method: 'HEAD', headers: { Origin: origin } });
  const reasons: string[] = [];
  if (res.status !== 200) {
    return [`HTTP ${res.status}`];
  }
  const length = res.headers.get('content-length');
  if (length !== null && Number(length) !== entry.size) {
    reasons.push(`content-length ${length} ≠ ${entry.size}`);
  }
  const type = res.headers.get('content-type');
  // O backup exige os dois campos, então a URL pública tem de mandar os dois.
  if (type !== entry.httpMetadata.contentType) {
    reasons.push(`content-type ${type} ≠ ${entry.httpMetadata.contentType}`);
  }
  const cache = res.headers.get('cache-control');
  if (cache !== entry.httpMetadata.cacheControl) {
    reasons.push(`cache-control ${cache} ≠ ${entry.httpMetadata.cacheControl}`);
  }
  if (!res.headers.get('access-control-allow-origin')) {
    reasons.push('sem access-control-allow-origin (falta a política CORS do bucket?)');
  }
  return reasons;
}

type Problem = { key: string; reasons: string[] };

/** Diferenças de presença, tamanho e metadados entre o backup e a lista do destino. */
function compareListing(manifest: BackupManifest, listed: ListedObject[]) {
  const index = new Map(listed.map((object) => [object.key, object]));
  const missing: string[] = [];
  const mismatched: Problem[] = [];
  const present: ManifestEntry[] = [];
  for (const entry of manifest.objects) {
    const current = index.get(entry.key);
    index.delete(entry.key);
    if (!current) {
      missing.push(entry.key);
      continue;
    }
    present.push(entry);
    const reasons = describeMapDiff('http_metadata', entry.httpMetadata, current.httpMetadata);
    if (current.size !== entry.size) {
      reasons.unshift(`tamanho ${current.size} ≠ ${entry.size}`);
    }
    if (!sameMap(current.customMetadata, entry.customMetadata)) {
      reasons.push('custom_metadata');
    }
    if (current.storageClass !== entry.storageClass) {
      // Recopiar não muda a classe: ela vem da configuração do bucket de destino.
      reasons.push(
        `storage_class ${current.storageClass} ≠ ${entry.storageClass} (classe padrão do bucket de destino)`
      );
    }
    if (reasons.length > 0) {
      mismatched.push({ key: entry.key, reasons });
    }
  }
  return { missing, mismatched, present, extra: [...index.keys()].sort(compareKeys) };
}

/** Os bytes: o etag é só indício; a prova é o sha256 do que o destino devolve. */
async function compareBytes(
  present: ManifestEntry[],
  destination: R2Endpoint,
  mismatched: Problem[],
  log: Log
): Promise<void> {
  log(`Baixando ${present.length} objetos do destino para comparar os bytes…`);
  let done = 0;
  await pool(present, CONCURRENCY, async (entry) => {
    const fetched = await getObject(destination, entry.key, entry.size);
    const reasons = headerMismatch(fetched, entry.httpMetadata);
    if (fetched.bytes.byteLength !== entry.size || sha256(fetched.bytes) !== entry.sha256) {
      reasons.unshift('bytes diferentes do backup (sha256)');
    }
    if (reasons.length > 0) {
      const found = mismatched.find((item) => item.key === entry.key);
      if (found) {
        found.reasons.push(...reasons);
      } else {
        mismatched.push({ key: entry.key, reasons });
      }
    }
    done += 1;
    if (done % 25 === 0 || done === present.length) {
      log(`  ${done}/${present.length}`);
    }
  });
  mismatched.sort((a, b) => compareKeys(a.key, b.key));
}

/** O que mudou na origem desde o backup. */
async function sourceDriftSince(manifest: BackupManifest, source: R2Endpoint): Promise<string[]> {
  const asListed: ListedObject[] = manifest.objects.map((entry) => ({
    key: entry.key,
    size: entry.size,
    etag: entry.etag,
    lastModified: entry.lastModified,
    httpMetadata: entry.httpMetadata,
    customMetadata: entry.customMetadata,
    storageClass: entry.storageClass,
    ssec: false,
  }));
  return listingDrift(asListed, await listAllObjects(source));
}

async function publicProblemsOf(
  present: ManifestEntry[],
  base: string,
  origin: string,
  log: Log
): Promise<Problem[]> {
  log(`Conferindo a URL pública ${base}…`);
  const problems: Problem[] = [];
  await pool(present, CONCURRENCY, async (entry) => {
    const reasons = await checkPublic(base, entry, origin);
    if (reasons.length > 0) {
      problems.push({ key: entry.key, reasons });
    }
  });
  return problems.sort((a, b) => compareKeys(a.key, b.key));
}

/**
 * Confere o destino contra o backup: lista, baixa cada objeto e compara sha256, tamanho e
 * metadados. Com `source`, confere também que a origem não mudou desde o backup; com
 * `publicBase`, que a URL pública serve cada objeto com os cabeçalhos certos e CORS.
 */
export async function verifyDestination(
  manifest: BackupManifest,
  destination: R2Endpoint,
  options: { source?: R2Endpoint; publicBase?: string; publicOrigin?: string; log: Log }
): Promise<VerifyReport> {
  const { missing, mismatched, present, extra } = compareListing(
    manifest,
    await listAllObjects(destination)
  );
  await compareBytes(present, destination, mismatched, options.log);
  const sourceDrift = options.source ? await sourceDriftSince(manifest, options.source) : null;
  const publicProblems = options.publicBase
    ? await publicProblemsOf(
        present,
        options.publicBase,
        options.publicOrigin ?? 'https://example.org',
        options.log
      )
    : null;

  const ok =
    missing.length === 0 &&
    mismatched.length === 0 &&
    extra.length === 0 &&
    (sourceDrift?.length ?? 0) === 0 &&
    (publicProblems?.length ?? 0) === 0;
  return {
    ok,
    checkedAt: new Date().toISOString(),
    destination: { accountId: destination.accountId, bucket: destination.bucket },
    objectCount: manifest.objectCount,
    totalBytes: manifest.totalBytes,
    missing,
    mismatched,
    extra,
    sourceDrift,
    publicProblems,
  };
}

/** O relatório em texto, para o terminal e para o comentário da issue. */
export function formatVerifyReport(report: VerifyReport): string {
  const lines = [
    report.ok ? 'CÓPIA CONFERIDA: o destino é igual ao backup.' : 'CÓPIA COM DIFERENÇAS.',
    `Destino: ${report.destination.bucket} (conta ${report.destination.accountId})`,
    `Backup: ${report.objectCount} objetos, ${report.totalBytes} bytes`,
    `Faltam no destino: ${report.missing.length}`,
    `Diferentes: ${report.mismatched.length}`,
    `Sobram no destino (não apagados): ${report.extra.length}`,
  ];
  if (report.sourceDrift !== null) {
    lines.push(`Mudanças na origem desde o backup: ${report.sourceDrift.length}`);
  }
  if (report.publicProblems !== null) {
    lines.push(`Problemas na URL pública: ${report.publicProblems.length}`);
  }
  const detail = (title: string, items: string[]) => {
    if (items.length > 0) {
      lines.push('', `${title}:`, ...items.slice(0, 50).map((item) => `  ${item}`));
      if (items.length > 50) {
        lines.push(`  … e mais ${items.length - 50}`);
      }
    }
  };
  // As chaves saem entre aspas (JSON): uma chave com caractere de controle não vira escape no
  // terminal nem texto solto no comentário da issue.
  const quoted = (key: string) => JSON.stringify(key);
  const problems = (items: Problem[]) =>
    items.map((item) => `${quoted(item.key)}: ${item.reasons.join('; ')}`);
  detail('Faltam', report.missing.map(quoted));
  detail('Diferentes', problems(report.mismatched));
  detail('Sobram', report.extra.map(quoted));
  detail('Origem mudou', report.sourceDrift ?? []);
  detail('URL pública', problems(report.publicProblems ?? []));
  return lines.join('\n');
}
