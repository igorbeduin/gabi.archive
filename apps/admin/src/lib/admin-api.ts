import {
  type ArchiveManifest,
  type CatalogName,
  DB_DOCUMENT,
  type DirectoryManifest,
  getManifestBaseUrl,
  parseArchiveManifest,
  parseDirectoryManifest,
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
    throw new Error(await readError(res));
  }
  return (await res.json()) as T;
}

export async function uploadMedia(
  file: File,
  key: string
): Promise<{ key: string; storedInR2: boolean }> {
  const form = new FormData();
  form.append('file', file);
  form.append('key', key);
  return requestJson('/api/media/upload', { method: 'POST', body: form });
}

export async function deleteObject(key: string): Promise<void> {
  await requestJson(`/api/media?key=${encodeURIComponent(key)}`, { method: 'DELETE' });
}

export async function putCatalog(
  name: CatalogName,
  manifest: ArchiveManifest | DirectoryManifest
): Promise<{ storedInR2: boolean }> {
  if (name === 'archive') {
    parseArchiveManifest(manifest);
  } else {
    parseDirectoryManifest(manifest);
  }
  return requestJson(`/api/catalogs/${name}`, {
    method: 'PUT',
    body: JSON.stringify(manifest),
  });
}

export async function putShowcase(
  slug: string,
  showcaseCase: ShowcaseCase
): Promise<{ storedInR2: boolean }> {
  const parsed = parseShowcaseCase(showcaseCase);
  return requestJson(`/api/showcase/${encodeURIComponent(slug)}`, {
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

async function fetchDocument(documentPath: string): Promise<unknown> {
  const url = `${getManifestBaseUrl()}/${documentPath}`;
  const res = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(4000) });
  if (!res.ok) {
    throw new Error(`Documento remoto ${documentPath}: ${res.status}`);
  }
  return res.json();
}

export function fetchCatalogFromR2(name: CatalogName): Promise<unknown> {
  return fetchDocument(DB_DOCUMENT.catalog(name));
}

export async function fetchShowcaseFromR2(slug: string): Promise<ShowcaseCase | null> {
  try {
    return parseShowcaseCase(await fetchDocument(DB_DOCUMENT.showcase(slug)));
  } catch {
    return null;
  }
}
