import { ZodError } from 'zod';
import { type CatalogName, DB_DOCUMENT, dbObjectKey } from './db-paths.ts';
import {
  type DatabaseIndex,
  parseDatabaseIndex,
  parseSiteConfig,
  type SiteConfig,
} from './db-schemas.ts';
import { getManifestBaseUrl } from './resolve-url.ts';
import {
  type ArchiveManifest,
  type ColagensManifest,
  type DirectoryManifest,
  type MusicManifest,
  parseArchiveManifest,
  parseColagensManifest,
  parseDirectoryManifest,
  parseMusicManifest,
  parseShowcaseCase,
  type ShowcaseCase,
} from './schemas.ts';

/**
 * Reader of the media database (ADR 010, ADR 011). R2 is the only source:
 * through the bucket binding where one exists (the site's Worker), through the
 * public URL elsewhere (dev, E2E, CLIs). There is no local fallback (#48).
 *
 * `createDb` memoises documents for its own lifetime only. Create one per
 * request: a Worker isolate outlives requests, so a module-level cache would
 * serve stale content forever.
 */

/** Resolves a document path (relative to `catalogs/`) to its JSON, or `null` if it does not exist. */
export type DbReader = (documentPath: string) => Promise<unknown | null>;

/** R2 could not be read (network, 5xx, timeout). Not the same as a missing document. */
export class DbUnavailableError extends Error {
  constructor(documentPath: string, cause: unknown) {
    super(
      `db: cannot read "${documentPath}": ${cause instanceof Error ? cause.message : String(cause)}`
    );
    this.name = 'DbUnavailableError';
  }
}

/** A document the site needs (index, config, catalog) is absent from the bucket. */
export class DbDocumentMissingError extends Error {
  constructor(documentPath: string) {
    super(`db: "${documentPath}" is missing from the bucket`);
    this.name = 'DbDocumentMissingError';
  }
}

/** Um campo que não passa no schema: só o caminho e o código do Zod, nunca o valor. */
export type DbInvalidField = { path: string; code: string };

/** No máximo tantos campos na mensagem; o resto vira uma contagem. */
const MAX_INVALID_FIELDS = 5;

/** Segmento de chave que pode ir para o log (ids e slugs); outro texto vira `*`. */
const SAFE_PATH_KEY = /^[A-Za-z0-9_-]{1,64}$/;

function formatIssuePath(path: readonly PropertyKey[]): string {
  let out = '';
  for (const segment of path) {
    if (typeof segment === 'number') {
      out += `[${segment}]`;
    } else {
      const key = typeof segment === 'string' && SAFE_PATH_KEY.test(segment) ? segment : '*';
      out += out ? `.${key}` : key;
    }
  }
  return out || '(raiz)';
}

/**
 * Os campos inválidos de um erro de parse. Do `ZodError`, o caminho e o código de cada issue; as
 * regras de consistência dos parsers (ids da `order`, slug duplicado…) lançam `Error` com valores
 * do documento na mensagem, então delas sai só o código `consistency`.
 */
function invalidFields(cause: unknown): DbInvalidField[] {
  if (cause instanceof ZodError) {
    return cause.issues.map((issue) => ({ path: formatIssuePath(issue.path), code: issue.code }));
  }
  return [{ path: '(documento)', code: 'consistency' }];
}

/**
 * O documento existe mas não passa no schema (#475). O site responde o mesmo 503 controlado dos
 * outros dois erros: quem conserta é o dono, e um 404 diria aos buscadores que a página sumiu. A
 * mensagem diz qual documento e quais campos (caminho e código do Zod) e nunca leva valor do
 * documento: sem `received`, sem a mensagem do Zod, sem `cause` (ADR 015).
 */
export class DbDocumentInvalidError extends Error {
  readonly documentPath: string;
  readonly fields: readonly DbInvalidField[];

  constructor(documentPath: string, cause: unknown) {
    const fields = invalidFields(cause);
    const shown = fields
      .slice(0, MAX_INVALID_FIELDS)
      .map((field) => `${field.path} (${field.code})`)
      .join(', ');
    const more =
      fields.length > MAX_INVALID_FIELDS ? ` e mais ${fields.length - MAX_INVALID_FIELDS}` : '';
    super(`db: "${documentPath}" inválido: ${shown}${more}`);
    this.name = 'DbDocumentInvalidError';
    this.documentPath = documentPath;
    this.fields = fields;
  }
}

/** Passa o documento pelo parser dele; a falha vira `DbDocumentInvalidError` (#475). */
function parseDocument<T>(documentPath: string, data: unknown, parse: (data: unknown) => T): T {
  try {
    return parse(data);
  } catch (err) {
    throw new DbDocumentInvalidError(documentPath, err);
  }
}

const DEFAULT_TIMEOUT_MS = 8000;

/** Reads `<base>/<path>` over HTTP (public R2 URL). 404 → `null`. */
export function httpDbReader(
  baseUrl: string = getManifestBaseUrl(),
  fetcher: typeof fetch = fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS
): DbReader {
  const base = baseUrl.replace(/\/+$/, '');
  return async (documentPath) => {
    let res: Response;
    try {
      res = await fetcher(`${base}/${documentPath}`, {
        cache: 'no-store',
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      throw new DbUnavailableError(documentPath, err);
    }
    if (res.status === 404) {
      return null;
    }
    if (!res.ok) {
      throw new DbUnavailableError(documentPath, new Error(`${res.status} ${res.statusText}`));
    }
    try {
      return await res.json();
    } catch (err) {
      throw new DbUnavailableError(documentPath, err);
    }
  };
}

/** Structural subset of an R2 bucket binding. */
export type DbBucket = {
  get(key: string): Promise<{ json<T = unknown>(): Promise<T> } | null>;
};

/** Reads `catalogs/<path>` through an R2 binding. Missing object → `null`. */
export function bucketDbReader(bucket: DbBucket): DbReader {
  return async (documentPath) => {
    let object: Awaited<ReturnType<DbBucket['get']>>;
    try {
      object = await bucket.get(dbObjectKey(documentPath));
    } catch (err) {
      throw new DbUnavailableError(documentPath, err);
    }
    if (!object) {
      return null;
    }
    try {
      return await object.json();
    } catch (err) {
      throw new DbUnavailableError(documentPath, err);
    }
  };
}

export type Db = {
  index(): Promise<DatabaseIndex>;
  site(): Promise<SiteConfig>;
  catalog(name: 'archive'): Promise<ArchiveManifest>;
  catalog(name: 'branding' | 'trabalhos'): Promise<DirectoryManifest>;
  catalog(name: 'colagens'): Promise<ColagensManifest>;
  catalog(name: 'music'): Promise<MusicManifest>;
  /** A case is public only if the index lists it; anything else is `null` (→ 404). */
  showcase(slug: string): Promise<ShowcaseCase | null>;
  showcases(): Promise<ShowcaseCase[]>;
};

export function createDb(reader: DbReader): Db {
  const memo = new Map<string, Promise<unknown | null>>();

  function read(documentPath: string): Promise<unknown | null> {
    let pending = memo.get(documentPath);
    if (!pending) {
      pending = reader(documentPath);
      memo.set(documentPath, pending);
      // a failed read must not stick for the rest of the request
      pending.catch(() => memo.delete(documentPath));
    }
    return pending;
  }

  async function required(documentPath: string): Promise<unknown> {
    const data = await read(documentPath);
    if (data == null) {
      throw new DbDocumentMissingError(documentPath);
    }
    return data;
  }

  const index = async () =>
    parseDocument(DB_DOCUMENT.index, await required(DB_DOCUMENT.index), parseDatabaseIndex);

  async function catalog(
    name: CatalogName
  ): Promise<ArchiveManifest | DirectoryManifest | ColagensManifest | MusicManifest> {
    const documentPath = DB_DOCUMENT.catalog(name);
    const data = await required(documentPath);
    if (name === 'archive') {
      return parseDocument(documentPath, data, parseArchiveManifest);
    }
    if (name === 'colagens') {
      return parseDocument(documentPath, data, parseColagensManifest);
    }
    if (name === 'music') {
      return parseDocument(documentPath, data, parseMusicManifest);
    }
    return parseDocument(documentPath, data, parseDirectoryManifest);
  }

  async function showcase(slug: string): Promise<ShowcaseCase | null> {
    const listed = (await index()).projects.some((project) => project.slug === slug);
    if (!listed) {
      return null;
    }
    const documentPath = DB_DOCUMENT.showcase(slug);
    const data = await read(documentPath);
    return data == null ? null : parseDocument(documentPath, data, parseShowcaseCase);
  }

  return {
    index,
    site: async () =>
      parseDocument(DB_DOCUMENT.site, await required(DB_DOCUMENT.site), parseSiteConfig),
    catalog: catalog as Db['catalog'],
    showcase,
    async showcases() {
      const slugs = (await index()).projects.map((project) => project.slug);
      const cases = await Promise.all(slugs.map((slug) => showcase(slug)));
      return cases.filter((entry): entry is ShowcaseCase => entry !== null);
    },
  };
}
