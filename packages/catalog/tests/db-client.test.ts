import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import {
  bucketDbReader,
  createDb,
  DbDocumentInvalidError,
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

/** Valor posto no campo inválido: não pode aparecer em nada que o erro leva para o log (#475). */
const SENTINEL = 'sentinela-475-vazamento';

/** Tudo o que um `console.error(err)` pode escrever: mensagem, stack e campos próprios. */
function loggable(err: unknown): string {
  const error = err as Error & { cause?: unknown };
  return [error.message, error.stack, JSON.stringify(error), String(error.cause ?? '')].join('\n');
}

async function invalidError(promise: Promise<unknown>): Promise<DbDocumentInvalidError> {
  const err = await promise.then(
    () => undefined,
    (reason: unknown) => reason
  );
  expect(err).toBeInstanceOf(DbDocumentInvalidError);
  return err as DbDocumentInvalidError;
}

describe('documento inválido (#475)', () => {
  it('um case fora do schema vira DbDocumentInvalidError com documento e campo, sem o valor', async () => {
    const langart = fixture('showcase/langart.json') as { media: unknown[] };
    const db = createDb(
      fixtureReader({
        'showcase/langart.json': {
          ...langart,
          media: [...langart.media, { type: 'text', text: `${SENTINEL} `.repeat(200) }],
        },
      })
    );
    const err = await invalidError(db.showcase('langart'));
    expect(err.name).toBe('DbDocumentInvalidError');
    expect(err.documentPath).toBe('showcase/langart.json');
    expect(err.fields).toEqual([{ path: 'media[1].text', code: expect.any(String) }]);
    expect(err.message).toContain('"showcase/langart.json"');
    expect(err.message).toContain('media[1].text');
    expect(err.cause).toBeUndefined();
    expect(loggable(err)).not.toContain(SENTINEL);
    // os outros documentos seguem legíveis na mesma instância
    expect((await db.showcase('a-leste'))?.slug).toBe('a-leste');
  });

  it('vale para o site.json pela mesma via', async () => {
    const site = fixture('site.json') as object;
    const db = createDb(fixtureReader({ 'site.json': { ...site, site: SENTINEL } }));
    const err = await invalidError(db.site());
    expect(err.documentPath).toBe('site.json');
    expect(err.fields).toEqual([{ path: 'site', code: 'invalid_type' }]);
    expect(loggable(err)).not.toContain(SENTINEL);
  });

  it('vale para um catálogo', async () => {
    const colagens = fixture('colagens.manifest.json') as object;
    const db = createDb(
      fixtureReader({ 'colagens.manifest.json': { ...colagens, items: SENTINEL } })
    );
    const err = await invalidError(db.catalog('colagens'));
    expect(err.documentPath).toBe('colagens.manifest.json');
    expect(err.fields.map((field) => field.path)).toEqual(['items']);
    expect(loggable(err)).not.toContain(SENTINEL);
  });

  it('a playlist inválida traz o caminho do campo e o código custom, sem o valor (#788)', async () => {
    const track = { id: 'a', key: 'music/a-1.mp3', title: 'A', ext: 'mp3' };
    const playlist = (items: unknown, order: unknown[] = ['a']) => ({
      version: 1,
      catalog: 'music',
      order,
      items,
    });
    const cases: [unknown, string][] = [
      [playlist({ a: { ...track, ext: SENTINEL } }), 'items.a.ext'],
      [playlist({ a: { ...track, key: `https://${SENTINEL}.example/a.mp3` } }), 'items.a.key'],
      [playlist({ a: track }, ['a', SENTINEL]), 'order[1]'],
      [playlist({ a: { ...track, id: SENTINEL } }), 'items.a.id'],
      [{ ...playlist({ a: track }), version: 2 }, 'version'],
    ];
    for (const [document, path] of cases) {
      const db = createDb(fixtureReader({ 'music.manifest.json': document }));
      const err = await invalidError(db.catalog('music'));
      expect(err.documentPath, path).toBe('music.manifest.json');
      expect(err.fields, path).toEqual([{ path, code: 'custom' }]);
      expect(loggable(err), path).not.toContain(SENTINEL);
    }
  });

  it('a regra de consistência do índice (slug duplicado) não leva o slug para a mensagem', async () => {
    const index = fixture('db.json') as { projects: Record<string, unknown>[] };
    const twin = { ...index.projects[0], slug: SENTINEL, path: `showcase/${SENTINEL}.json` };
    const db = createDb(fixtureReader({ 'db.json': { ...index, projects: [twin, twin] } }));
    const err = await invalidError(db.showcase('langart'));
    expect(err.documentPath).toBe('db.json');
    expect(err.fields).toEqual([{ path: '(documento)', code: 'consistency' }]);
    expect(loggable(err)).not.toContain(SENTINEL);
  });

  it('chave de registro que não parece id vira * no caminho', () => {
    const key = `${SENTINEL} <b>`;
    const parsed = z.record(z.string(), z.number()).safeParse({ [key]: 'x', ok: 'y' });
    const err = new DbDocumentInvalidError('archive.manifest.json', parsed.error);
    expect(err.fields.map((field) => field.path).sort()).toEqual(['*', 'ok']);
    expect(loggable(err)).not.toContain(SENTINEL);
  });

  it('lista no máximo cinco campos e conta o resto', () => {
    const parsed = z.array(z.number()).safeParse(Array.from({ length: 7 }, () => SENTINEL));
    const err = new DbDocumentInvalidError('x.json', parsed.error);
    expect(err.fields).toHaveLength(7);
    expect(err.message).toContain('[4] (invalid_type)');
    expect(err.message).not.toContain('[5]');
    expect(err.message).toContain('e mais 2');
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
