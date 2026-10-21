import { describe, expect, it } from 'vitest';
import { DbUnavailableError } from '../src/db-client.ts';
import { readPreviousState } from '../src/ingest/previous-state.ts';

const branding = {
  version: 1,
  catalog: 'directory',
  category: 'branding',
  order: ['projeto-abc'],
  items: {
    'projeto-abc': {
      id: 'projeto-abc',
      slug: 'estudio-aurora',
      title: 'Estúdio Aurora (editado no admin)',
      category: 'branding',
      hover: { key: 'hover/estudio-aurora.jpg' },
    },
  },
};
const aurora = { title: 'Estúdio Aurora', slug: 'estudio-aurora', category: 'branding', media: [] };

function reader(docs: Record<string, unknown>) {
  const reads: string[] = [];
  return {
    reads,
    read: async (documentPath: string) => {
      reads.push(documentPath);
      return docs[documentPath] ?? null;
    },
  };
}

describe('readPreviousState (#46)', () => {
  it('reads the listings and the case of each listed slug (not id)', async () => {
    const { read, reads } = reader({
      'branding.manifest.json': branding,
      'showcase/estudio-aurora.json': aurora,
    });
    const state = await readPreviousState(read, {
      projects: true,
      archive: false,
      colagens: false,
    });
    expect(state.directories.branding?.items['projeto-abc']?.title).toBe(
      'Estúdio Aurora (editado no admin)'
    );
    expect(state.directories.trabalhos).toBeUndefined();
    expect(Object.keys(state.cases)).toEqual(['estudio-aurora']);
    expect(reads).not.toContain('archive.manifest.json');
  });

  it('treats a missing catalog as empty', async () => {
    const { read } = reader({});
    const state = await readPreviousState(read, { projects: true, archive: true, colagens: true });
    expect(state).toEqual({ directories: {}, cases: {}, archive: undefined, colagens: undefined });
  });

  it('propagates a read failure instead of ingesting blind', async () => {
    const read = async (documentPath: string) => {
      throw new DbUnavailableError(documentPath, new Error('503'));
    };
    await expect(
      readPreviousState(read, { projects: true, archive: false, colagens: false })
    ).rejects.toThrow(DbUnavailableError);
  });
});
