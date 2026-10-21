import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  bucketDbReader,
  createDb,
  DbDocumentMissingError,
  type DbReader,
  DbUnavailableError,
  httpDbReader,
} from '../src/db-client.ts';

/** The git mirror is now only a fixture for tests (ADR 011). */
const FIXTURES = path.resolve(import.meta.dirname, '../db');
function fixture(documentPath: string): unknown {
  return JSON.parse(readFileSync(path.join(FIXTURES, documentPath), 'utf8'));
}

function fixtureReader(overrides: Record<string, unknown> = {}): DbReader & { calls: string[] } {
  const calls: string[] = [];
  const reader = (async (documentPath: string) => {
    calls.push(documentPath);
    if (documentPath in overrides) {
      return overrides[documentPath];
    }
    try {
      return fixture(documentPath);
    } catch {
      return null;
    }
  }) as DbReader & { calls: string[] };
  reader.calls = calls;
  return reader;
}

describe('createDb', () => {
  it('parses the site config and the catalogs', async () => {
    const db = createDb(fixtureReader());
    expect((await db.site()).site.name).toBeTruthy();
    expect((await db.catalog('archive')).catalog).toBe('archive');
    expect((await db.catalog('branding')).category).toBe('branding');
    expect((await db.catalog('colagens')).catalog).toBe('colagens');
  });

  it('reads each document once per instance (one instance per request)', async () => {
    const reader = fixtureReader();
    const db = createDb(reader);
    await Promise.all([db.site(), db.site(), db.site()]);
    expect(reader.calls.filter((p) => p === 'site.json')).toHaveLength(1);

    const next = createDb(reader);
    await next.site();
    expect(reader.calls.filter((p) => p === 'site.json')).toHaveLength(2);
  });

  it('serves only cases listed in the index', async () => {
    const db = createDb(
      fixtureReader({
        'showcase/orphan.json': { ...(fixture('showcase/langart.json') as object), slug: 'orphan' },
      })
    );
    expect((await db.showcase('langart'))?.slug).toBe('langart');
    expect(await db.showcase('orphan')).toBeNull();
    expect(await db.showcase('nope')).toBeNull();
    const all = await db.showcases();
    expect(all.map((entry) => entry.slug).sort()).toEqual(
      (fixture('db.json') as { projects: { slug: string }[] }).projects.map((p) => p.slug).sort()
    );
  });

  it('a missing required document is an error, not a fallback', async () => {
    const db = createDb(fixtureReader({ 'site.json': null }));
    await expect(db.site()).rejects.toBeInstanceOf(DbDocumentMissingError);
  });

  it('a failed read is retried within the same instance', async () => {
    let fail = true;
    const reader: DbReader = async (p) => {
      if (fail) {
        fail = false;
        throw new DbUnavailableError(p, new Error('boom'));
      }
      return fixture(p);
    };
    const db = createDb(reader);
    await expect(db.site()).rejects.toBeInstanceOf(DbUnavailableError);
    expect((await db.site()).site.name).toBeTruthy();
  });
});

describe('httpDbReader', () => {
  it('reads <base>/<path>, maps 404 to null and other failures to DbUnavailableError', async () => {
    const fetcher = vi.fn(async (url: string) => {
      if (url.endsWith('/site.json')) {
        return new Response(JSON.stringify({ ok: 1 }), { status: 200 });
      }
      if (url.endsWith('/missing.json')) {
        return new Response('', { status: 404 });
      }
      return new Response('', { status: 500, statusText: 'Server Error' });
    }) as unknown as typeof fetch;
    const read = httpDbReader('https://cdn.test/catalogs/', fetcher);

    expect(await read('site.json')).toEqual({ ok: 1 });
    expect(vi.mocked(fetcher).mock.calls[0]?.[0]).toBe('https://cdn.test/catalogs/site.json');
    expect(await read('missing.json')).toBeNull();
    await expect(read('broken.json')).rejects.toBeInstanceOf(DbUnavailableError);
  });

  it('a network error is DbUnavailableError', async () => {
    const read = httpDbReader('https://cdn.test/catalogs', (async () => {
      throw new TypeError('network');
    }) as unknown as typeof fetch);
    await expect(read('site.json')).rejects.toBeInstanceOf(DbUnavailableError);
  });
});

describe('bucketDbReader', () => {
  it('reads catalogs/<path> from the binding; missing object is null', async () => {
    const keys: string[] = [];
    const read = bucketDbReader({
      async get(key) {
        keys.push(key);
        return key === 'catalogs/site.json' ? { json: async <T>() => ({ ok: 1 }) as T } : null;
      },
    });
    expect(await read('site.json')).toEqual({ ok: 1 });
    expect(await read('nope.json')).toBeNull();
    expect(keys).toEqual(['catalogs/site.json', 'catalogs/nope.json']);
  });

  it('a binding error is DbUnavailableError', async () => {
    const read = bucketDbReader({
      async get() {
        throw new Error('r2 down');
      },
    });
    await expect(read('site.json')).rejects.toBeInstanceOf(DbUnavailableError);
  });
});
