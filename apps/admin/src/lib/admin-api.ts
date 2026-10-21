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
  type ShowcaseCase,
  type SiteConfig,
} from '@gabi/catalog';

export type { CatalogName };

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
  const form = new FormData();
  form.append('file', file);
  form.append('key', key);
  return requestJson('/api/media/upload', { method: 'POST', body: form });
}

export async function putCatalog(
  name: CatalogName,
  manifest: ArchiveManifest | DirectoryManifest | ColagensManifest | MusicManifest
): Promise<void> {
  if (name === 'archive') {
    parseArchiveManifest(manifest);
  } else if (name === 'colagens') {
    parseColagensManifest(manifest);
  } else if (name === 'music') {
    parseMusicManifest(manifest);
  } else {
    parseDirectoryManifest(manifest);
  }
  await requestJson(`/api/catalogs/${name}`, {
    method: 'PUT',
    body: JSON.stringify(manifest),
  });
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

export async function putShowcase(slug: string, showcaseCase: ShowcaseCase): Promise<void> {
  const parsed = parseShowcaseCase(showcaseCase);
  await requestJson(`/api/showcase/${encodeURIComponent(slug)}`, {
    method: 'PUT',
    body: JSON.stringify(parsed),
  });
}

export async function deleteShowcase(slug: string): Promise<void> {
  await requestJson(`/api/showcase/${encodeURIComponent(slug)}`, { method: 'DELETE' });
}

export async function putSiteConfig(config: SiteConfig): Promise<{ storedInR2: boolean }> {
  return requestJson('/api/config/site', {
    method: 'PUT',
    body: JSON.stringify(config),
  });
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

export async function fetchShowcaseFromR2(slug: string): Promise<ShowcaseCase | null> {
  const url = `${getManifestBaseUrl()}/showcase/${encodeURIComponent(slug)}.json`;
  const res = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(4000) });
  if (!res.ok) {
    return null;
  }
  try {
    return parseShowcaseCase(await res.json());
  } catch {
    return null;
  }
}
