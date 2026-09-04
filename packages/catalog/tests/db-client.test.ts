import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearDbCache,
  dbSourceMode,
  fetchCatalogDocument,
  fetchSiteConfig,
  listShowcaseSlugs,
  readDbDocument,
} from '../src/db-client.ts';

const ORIGINAL_ENV = { ...process.env };
const realFetch = globalThis.fetch;

function remoteDocument(data: unknown) {
  return vi.fn(async () => new Response(JSON.stringify(data), { status: 200 }));
}

beforeEach(() => {
  clearDbCache();
  process.env.PUBLIC_MEDIA_MANIFEST_BASE = 'https://cdn.test/catalogs';
});

afterEach(() => {
  process.env = { ...ORIGINAL_ENV };
  globalThis.fetch = realFetch;
  clearDbCache();
});

describe('dbSourceMode', () => {
  it('defaults to auto and accepts the two explicit modes', () => {
    expect(dbSourceMode()).toBe('auto');
    process.env.GABI_DB_SOURCE = 'remote';
    expect(dbSourceMode()).toBe('remote');
    process.env.GABI_DB_SOURCE = 'local';
    expect(dbSourceMode()).toBe('local');
    process.env.GABI_DB_SOURCE = 'nonsense';
    expect(dbSourceMode()).toBe('auto');
  });
});

describe('readDbDocument', () => {
  it('prefers the bucket', async () => {
    const fetchMock = remoteDocument({ hello: 'r2' });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const document = await readDbDocument('site.json');

    expect(document.source).toBe('remote');
    expect(document.data).toEqual({ hello: 'r2' });
    expect(fetchMock).toHaveBeenCalledWith(
      'https://cdn.test/catalogs/site.json',
      expect.objectContaining({ cache: 'no-store' })
    );
  });

  it('falls back to the mirror when the bucket does not answer', async () => {
    globalThis.fetch = vi.fn(async () => new Response('nope', { status: 404 })) as never;

    const document = await readDbDocument('archive.manifest.json');

    expect(document.source).toBe('local');
    expect(document.location).toContain(path.join('packages', 'catalog', 'db'));
  });

  it('fails loudly in remote mode, so a bad deploy is not silently stale', async () => {
    process.env.GABI_DB_SOURCE = 'remote';
    globalThis.fetch = vi.fn(async () => new Response('nope', { status: 500 })) as never;

    await expect(readDbDocument('site.json')).rejects.toThrow(/cannot read remote/);
  });

  it('never touches the network in local mode', async () => {
    process.env.GABI_DB_SOURCE = 'local';
    const fetchMock = vi.fn();
    globalThis.fetch = fetchMock as never;

    const document = await readDbDocument('site.json');

    expect(document.source).toBe('local');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('reads each document once per process', async () => {
    const fetchMock = remoteDocument({ hello: 'r2' });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await readDbDocument('site.json');
    await readDbDocument('site.json');

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('mirror documents', () => {
  beforeEach(() => {
    process.env.GABI_DB_SOURCE = 'local';
  });

  it('parses the catalogs that ship in the repository', async () => {
    const archive = await fetchCatalogDocument('archive');
    const branding = await fetchCatalogDocument('branding');

    expect(archive.order.length).toBeGreaterThan(0);
    expect(branding.category).toBe('branding');
  });

  it('parses the site configuration', async () => {
    const config = await fetchSiteConfig();

    expect(config.site.titleTemplate).toContain('%s');
    expect(config.about.clients.length).toBeGreaterThan(0);
  });

  it('lists the cases from the folder when there is no index', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'gabi-db-'));
    await writeFile(path.join(dir, 'not-json.txt'), 'x');
    process.env.GABI_DB_DIR = dir;

    expect(await listShowcaseSlugs()).toEqual([]);
  });
});

describe('listShowcaseSlugs', () => {
  it('enumerates through the index when the bucket answers', async () => {
    globalThis.fetch = vi.fn(async (input: unknown) => {
      const url = String(input);
      if (url.endsWith('db.json')) {
        return new Response(
          JSON.stringify({
            version: 1,
            kind: 'gabi-archive-db',
            generatedAt: '2026-09-04T00:00:00.000Z',
            config: { path: 'site.json' },
            catalogs: {
              archive: { path: 'archive.manifest.json' },
              branding: { path: 'branding.manifest.json' },
              trabalhos: { path: 'trabalhos.manifest.json' },
            },
            projects: [
              { slug: 'um', category: 'branding', path: 'showcase/um.json' },
              { slug: 'dois', category: 'trabalhos', path: 'showcase/dois.json' },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response('nope', { status: 404 });
    }) as never;

    expect(await listShowcaseSlugs()).toEqual(['um', 'dois']);
  });
});
