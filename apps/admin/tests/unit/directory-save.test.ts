import type { DirectoryManifest, ShowcaseCase } from '@gabi/catalog';
import { describe, expect, it } from 'vitest';
import { isCleanSave, partialSaveMessage, writeDirectoryCases } from '../../src/lib/directory-save';

function listing(slugs: string[]): DirectoryManifest {
  return {
    version: 1,
    catalog: 'directory',
    category: 'branding',
    order: slugs,
    items: Object.fromEntries(
      slugs.map((slug) => [
        slug,
        { id: slug, slug, title: slug, category: 'branding', hover: { key: `hover/${slug}.jpg` } },
      ])
    ),
  };
}

function showcases(slugs: string[]): Map<string, ShowcaseCase> {
  return new Map(
    slugs.map((slug) => [slug, { title: slug, slug, category: 'branding', media: [] }])
  );
}

function recorder(fail: { put?: string[]; del?: string[]; reindex?: boolean } = {}) {
  const calls: string[] = [];
  return {
    calls,
    writes: {
      putShowcase: async (slug: string) => {
        calls.push(`put ${slug}`);
        if (fail.put?.includes(slug)) {
          throw new Error('500');
        }
      },
      deleteShowcase: async (slug: string) => {
        calls.push(`delete ${slug}`);
        if (fail.del?.includes(slug)) {
          throw new Error('500');
        }
      },
      reindexDatabase: async () => {
        calls.push('reindex');
        if (fail.reindex) {
          throw new Error('500');
        }
      },
    },
  };
}

describe('writeDirectoryCases (#62)', () => {
  it('writes every case, deletes, then reindexes', async () => {
    const { calls, writes } = recorder();
    const result = await writeDirectoryCases(writes, listing(['a', 'b']), showcases(['a', 'b']), [
      'old',
    ]);
    expect(calls).toEqual(['put a', 'put b', 'delete old', 'reindex']);
    expect(isCleanSave(result)).toBe(true);
  });

  it('keeps going after a failed case and still reindexes', async () => {
    const { calls, writes } = recorder({ put: ['a'], del: ['old'] });
    const result = await writeDirectoryCases(
      writes,
      listing(['a', 'b', 'c']),
      showcases(['a', 'b', 'c']),
      ['old', 'gone']
    );
    expect(calls).toEqual(['put a', 'put b', 'put c', 'delete old', 'delete gone', 'reindex']);
    expect(result).toEqual({ failedPuts: ['a'], failedDeletes: ['old'], reindexFailed: false });
    expect(isCleanSave(result)).toBe(false);
    expect(partialSaveMessage(result)).toBe(
      'Lista salva, mas cases não gravados: a; cases não removidos: old. Salve de novo para tentar.'
    );
  });

  it('reports a failed reindex', async () => {
    const { writes } = recorder({ reindex: true });
    const result = await writeDirectoryCases(writes, listing(['a']), showcases(['a']), []);
    expect(result.reindexFailed).toBe(true);
    expect(partialSaveMessage(result)).toContain('o índice (db.json) não foi atualizado');
  });
});
