import { describe, expect, it } from 'vitest';
import { DbDocumentMissingError, DbUnavailableError } from '../src/db-client.ts';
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
  return async (documentPath: string) => docs[documentPath] ?? null;
}

describe('readPreviousState (#46)', () => {
  it('reads the listings and the case of each listed slug (not id)', async () => {
    const state = await readPreviousState(
      reader({
        'db.json': {},
        'branding.manifest.json': branding,
        'showcase/estudio-aurora.json': aurora,
      })
    );
    expect(state.directories.branding?.items['projeto-abc']?.title).toBe(
      'Estúdio Aurora (editado no admin)'
    );
    expect(state.directories.trabalhos).toBeUndefined();
    expect(Object.keys(state.cases)).toEqual(['estudio-aurora']);
  });

  it('treats a missing catalog as empty', async () => {
    const state = await readPreviousState(reader({ 'db.json': {} }));
    expect(state).toEqual({
      directories: {},
      cases: {},
      archive: undefined,
      colagens: undefined,
      music: undefined,
    });
  });

  it('refuses a bucket without db.json (wrong URL, not an empty database)', async () => {
    await expect(readPreviousState(reader({ 'branding.manifest.json': branding }))).rejects.toThrow(
      DbDocumentMissingError
    );
  });

  it('propagates a read failure instead of ingesting blind', async () => {
    const read = async (documentPath: string) => {
      throw new DbUnavailableError(documentPath, new Error('503'));
    };
    await expect(readPreviousState(read)).rejects.toThrow(DbUnavailableError);
  });
});
