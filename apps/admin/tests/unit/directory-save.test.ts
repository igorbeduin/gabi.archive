import { parseShowcaseCase, type ShowcaseCase } from '@gabi/catalog';
import { describe, expect, it, vi } from 'vitest';
import {
  invalidCaseReason,
  invalidCasesNotice,
  isCleanSave,
  partialSaveMessage,
  writeDirectoryCases,
} from '../../src/lib/directory-save';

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
  // Os erros são logados para diagnóstico; não poluir a saída do teste.
  vi.spyOn(console, 'error').mockImplementation(() => undefined);

  it('writes every case, deletes, then reindexes', async () => {
    const { calls, writes } = recorder();
    const result = await writeDirectoryCases(writes, showcases(['a', 'b']), ['old']);
    expect(calls).toEqual(['put a', 'put b', 'delete old', 'reindex']);
    expect(isCleanSave(result)).toBe(true);
  });

  it('keeps going after a failed case and still reindexes', async () => {
    const { calls, writes } = recorder({ put: ['a'], del: ['old'] });
    const result = await writeDirectoryCases(writes, showcases(['a', 'b', 'c']), ['old', 'gone']);
    expect(calls).toEqual(['put a', 'put b', 'put c', 'delete old', 'delete gone', 'reindex']);
    expect(result).toEqual({
      failedPuts: ['a'],
      failedDeletes: ['old'],
      heldDeletes: [],
      reindexError: null,
    });
    expect(isCleanSave(result)).toBe(false);
    expect(partialSaveMessage(result)).toBe(
      'Lista salva, mas cases não gravados: a; cases não removidos: old. Salve de novo para tentar.'
    );
  });

  it('não apaga o slug antigo enquanto o case do slug novo não foi gravado (#462)', async () => {
    const { calls, writes } = recorder({ put: ['novo'] });
    const replacedBy = new Map([
      ['antigo', 'novo'],
      ['velho', 'b'],
    ]);
    const result = await writeDirectoryCases(
      writes,
      showcases(['novo', 'b']),
      ['antigo', 'velho', 'gone'],
      replacedBy
    );
    expect(calls).toEqual(['put novo', 'put b', 'delete velho', 'delete gone', 'reindex']);
    // Segurado de propósito (#590): não é um delete que falhou.
    expect(result).toEqual({
      failedPuts: ['novo'],
      failedDeletes: [],
      heldDeletes: ['antigo'],
      reindexError: null,
    });
    expect(isCleanSave(result)).toBe(false);
  });

  it('o toast não diz "não removido" do slug antigo segurado de propósito (#590)', async () => {
    const { writes } = recorder({ put: ['novo'], del: ['gone'] });
    const result = await writeDirectoryCases(
      writes,
      showcases(['novo']),
      ['antigo', 'gone'],
      new Map([['antigo', 'novo']])
    );
    expect(partialSaveMessage(result)).toBe(
      'Lista salva, mas cases não gravados: novo; cases não removidos: gone. Salve de novo para tentar.'
    );
  });

  it('reports a failed reindex', async () => {
    const { writes } = recorder({ reindex: true });
    const result = await writeDirectoryCases(writes, showcases(['a']), []);
    expect(result.reindexError).not.toBeNull();
    // Com o motivo (#204): quem salva Branding fica sabendo que a causa está noutro documento.
    expect(partialSaveMessage(result)).toBe(
      `Lista salva, mas o índice (db.json) não foi atualizado: ${result.reindexError}. Salve de novo para tentar.`
    );
  });
});

describe('case inválido ao carregar a board (#215)', () => {
  it('resume o primeiro problema do schema com o caminho do campo', () => {
    let err: unknown;
    try {
      parseShowcaseCase({ title: 'X', slug: 'x', category: 'branding', media: [{}] });
    } catch (caught) {
      err = caught;
    }
    expect(invalidCaseReason(err)).toMatch(/^media\.0(\.\w+)?: /);
  });

  it('usa a mensagem de um erro comum', () => {
    expect(invalidCaseReason(new Error('JSON quebrado'))).toBe('JSON quebrado');
    expect(invalidCaseReason(new Error(''))).toBe('documento fora do formato');
  });

  it('avisa cada slug e diz que salvar recria um case vazio', () => {
    expect(
      invalidCasesNotice([
        { slug: 'a', reason: 'media: Required' },
        { slug: 'b', reason: 'title: Required' },
      ])
    ).toBe(
      'O case de a estava inválido (media: Required); salvar recria um case vazio. ' +
        'O case de b estava inválido (title: Required); salvar recria um case vazio.'
    );
    expect(invalidCasesNotice([])).toBe('');
  });
});
