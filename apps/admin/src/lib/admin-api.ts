import {
  type ArchiveManifest,
  type CatalogName,
  type ColagensManifest,
  type DirectoryManifest,
  getManifestBaseUrl,
  type MusicManifest,
  parseArchiveManifest,
  parseColagensManifest,
  parseDirectoryManifest,
  parseMusicManifest,
  parseShowcaseCase,
  parseSiteConfig,
  type ShowcaseCase,
  type SiteConfig,
} from '@gabi/catalog';
import { checkMediaUpload } from '../../functions/lib/media-types';
import {
  type BaseVersion,
  baseVersionHeader,
  documentVersion,
  STALE_DOCUMENT_ERROR,
} from './document-version';

export type { BaseVersion, CatalogName };

async function readError(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { error?: unknown };
    if (typeof body.error === 'string' && body.error) {
      return body.error;
    }
  } catch {
    // ignore
  }
  return `${res.status} ${res.statusText}`;
}

/** Erro HTTP da API do admin, com o status para quem precisa distinguir 404. */
export class AdminApiError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message);
  }
}

async function requestJson<T>(url: string, init: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: 'include',
    ...init,
    headers: {
      accept: 'application/json',
      ...(init.body instanceof FormData ? {} : { 'content-type': 'application/json' }),
      ...init.headers,
    },
  });
  if (!res.ok) {
    throw new AdminApiError(await readError(res), res.status);
  }
  return (await res.json()) as T;
}

export async function uploadMedia(file: File, key: string): Promise<{ key: string }> {
  // A mesma tabela do servidor (#207): recusa antes de subir, com a mensagem certa.
  const checked = checkMediaUpload(key, file);
  if ('error' in checked) {
    throw new AdminApiError(checked.error, 400);
  }
  const form = new FormData();
  form.append('file', file);
  form.append('key', key);
  return requestJson('/api/media/upload', { method: 'POST', body: form });
}

/**
 * Grava o manifesto se o R2 ainda tem a versão `base` que a board carregou
 * (#93); senão a API responde 409 e nada é gravado. Devolve a versão nova.
 */
export async function putCatalog(
  name: CatalogName,
  manifest: ArchiveManifest | DirectoryManifest | ColagensManifest | MusicManifest,
  base: BaseVersion
): Promise<BaseVersion> {
  if (name === 'archive') {
    parseArchiveManifest(manifest);
  } else if (name === 'colagens') {
    parseColagensManifest(manifest);
  } else if (name === 'music') {
    parseMusicManifest(manifest);
  } else {
    parseDirectoryManifest(manifest);
  }
  const res = await requestJson<{ version?: string }>(`/api/catalogs/${name}`, {
    method: 'PUT',
    headers: baseVersionHeader(base),
    body: JSON.stringify(manifest),
  });
  return res.version ?? (await documentVersion(manifest));
}

/**
 * Antes de um save que grava vários documentos: recusa (sem gravar nada) se
 * algum deles mudou no R2 desde que a board carregou (#93). As chaves são
 * caminhos em `catalogs/` (`DB_DOCUMENT`).
 */
export async function assertUnchanged(documents: Record<string, BaseVersion>): Promise<void> {
  const { stale } = await requestJson<{ stale: string[] }>('/api/db/check', {
    method: 'POST',
    body: JSON.stringify({ documents }),
  });
  if (stale.length > 0) {
    throw new AdminApiError(STALE_DOCUMENT_ERROR, 409);
  }
}

/** Removes bytes from the bucket (`DELETE /api/media`). */
export async function deleteMedia(key: string): Promise<void> {
  await requestJson(`/api/media?key=${encodeURIComponent(key)}`, { method: 'DELETE' });
}

export type PruneResult = { deleted: string[]; kept: string[]; failed: string[] };

/**
 * Apaga as mídias que o banco atual não usa mais (`POST /api/media/prune`).
 * O servidor confere a referência no bucket: chave ainda usada fica (#60).
 */
export async function pruneMedia(keys: string[]): Promise<PruneResult> {
  return requestJson('/api/media/prune', { method: 'POST', body: JSON.stringify({ keys }) });
}

/** Objetos de mídia sem referência no banco, com mais de 24 h (`GET /api/media/orphans`). */
export async function fetchOrphanMedia(): Promise<{ orphans: string[] }> {
  return requestJson('/api/media/orphans', { method: 'GET' });
}

/** Como `putCatalog`: grava o case só se o R2 ainda tem a versão `base` (#93). */
export async function putShowcase(
  slug: string,
  showcaseCase: ShowcaseCase,
  base: BaseVersion
): Promise<BaseVersion> {
  const parsed = parseShowcaseCase(showcaseCase);
  const res = await requestJson<{ version?: string }>(`/api/showcase/${encodeURIComponent(slug)}`, {
    method: 'PUT',
    headers: baseVersionHeader(base),
    body: JSON.stringify(parsed),
  });
  return res.version ?? (await documentVersion(parsed));
}

/** Apaga o case só se o R2 ainda tem a versão `base` (#590); senão, `AdminApiError` 409. */
export async function deleteShowcase(slug: string, base: BaseVersion): Promise<void> {
  await requestJson(`/api/showcase/${encodeURIComponent(slug)}`, {
    method: 'DELETE',
    headers: baseVersionHeader(base),
  });
}

/** Como `putCatalog`: grava o `site.json` só se o R2 ainda tem a versão `base` (#93, #130). */
export async function putSiteConfig(config: SiteConfig, base: BaseVersion): Promise<BaseVersion> {
  const parsed = parseSiteConfig(config);
  const res = await requestJson<{ version?: string }>('/api/config/site', {
    method: 'PUT',
    headers: baseVersionHeader(base),
    body: JSON.stringify(parsed),
  });
  return res.version ?? (await documentVersion(parsed));
}

/** O `site.json` do R2 e a versão dele (#93); `null` quando ainda não foi publicado. */
export async function fetchSiteConfigFromR2(): Promise<{
  config: SiteConfig;
  version: string;
} | null> {
  const res = await fetch('/api/config/site', {
    credentials: 'include',
    headers: { accept: 'application/json' },
  });
  if (res.status === 404) {
    return null;
  }
  if (!res.ok) {
    throw new AdminApiError(await readError(res), res.status);
  }
  const raw: unknown = await res.json();
  return { config: parseSiteConfig(raw), version: await documentVersion(raw) };
}

/**
 * Rebuilds `catalogs/db.json`. The public build enumerates the Showcase cases
 * through that index, so a save that skips this step publishes nothing new.
 */
export async function reindexDatabase(): Promise<{ projects: number }> {
  return requestJson('/api/db/reindex', { method: 'POST' });
}

export async function fetchCatalogFromR2(name: CatalogName): Promise<unknown> {
  return requestJson(`/api/catalogs/${name}`, { method: 'GET', credentials: 'include' });
}

/**
 * `fetch` para ler documentos pela URL pública sem o cache da borda
 * (`max-age=60`): a versão que a board guarda precisa ser a de agora, senão o
 * save logo depois de outro é recusado à toa (#93).
 */
export const freshDbFetch: typeof fetch = (input, init) =>
  fetch(`${String(input)}?fresh=${Date.now()}`, init);

export async function fetchShowcaseFromR2(
  slug: string
): Promise<{ showcase: ShowcaseCase; version: string } | null> {
  const url = `${getManifestBaseUrl()}/showcase/${encodeURIComponent(slug)}.json`;
  const res = await freshDbFetch(url, { cache: 'no-store', signal: AbortSignal.timeout(4000) });
  if (!res.ok) {
    return null;
  }
  try {
    const data: unknown = await res.json();
    return { showcase: parseShowcaseCase(data), version: await documentVersion(data) };
  } catch {
    return null;
  }
}
