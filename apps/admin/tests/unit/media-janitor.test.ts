import { type ArchiveManifest, migrateColagensBackground } from '@gabi/catalog';
import { describe, expect, it, vi } from 'vitest';
import { createMediaJanitor } from '../../src/lib/media-janitor';

function archive(keys: Record<string, string>): ArchiveManifest {
  return {
    version: 1,
    catalog: 'archive',
    order: Object.keys(keys),
    items: Object.fromEntries(
      Object.entries(keys).map(([id, key]) => [
        id,
        {
          id,
          key,
          alt: '',
          title: '',
          date: '',
          width: 1,
          height: 1,
          ext: 'jpg',
          formats: ['webp'],
        },
      ])
    ),
  };
}

describe('createMediaJanitor (#60)', () => {
  it('prunes, after the save, the media the saved state no longer uses', async () => {
    const prune = vi.fn(async (keys: string[]) => ({ deleted: keys, kept: [], failed: [] }));
    const janitor = createMediaJanitor(prune);
    janitor.reset({ archive: archive({ a: 'archive/a-1', b: 'archive/b-1' }) });

    const left = await janitor.afterSave({
      archive: archive({ a: 'archive/a-2', b: 'archive/b-1' }),
    });
    expect(prune).toHaveBeenCalledWith(['archive/a-1.jpg', 'archive/a-1.webp']);
    expect(left).toEqual([]);
  });

  it('keeps a file uploaded during the save, live only in the current state (#461)', async () => {
    const prune = vi.fn(async (keys: string[]) => ({ deleted: keys, kept: [], failed: [] }));
    const janitor = createMediaJanitor(prune);
    janitor.reset({ archive: archive({ a: 'archive/a-1' }) });
    // O upload termina durante o PUT: o documento gravado ainda usa a-1, o quadro já usa a-2.
    janitor.track('archive/a-2.jpg');
    const saved = { archive: archive({ a: 'archive/a-1' }) };
    const current = { archive: archive({ a: 'archive/a-2' }) };

    expect(await janitor.afterSave(saved, current)).toEqual([]);
    // Só o .avif possível do upload (que não existe) entra; o arquivo enviado e o antigo ficam.
    expect(prune).toHaveBeenCalledWith(['archive/a-2.avif']);
    // O save seguinte grava a-2: a-1 sai do bucket, a-2 fica.
    await janitor.afterSave(current, current);
    expect(prune).toHaveBeenCalledWith(['archive/a-1.jpg', 'archive/a-1.webp']);
  });

  it('also prunes a file uploaded and replaced before the save', async () => {
    const prune = vi.fn(async (keys: string[]) => ({ deleted: keys, kept: [], failed: [] }));
    const janitor = createMediaJanitor(prune);
    janitor.reset({ archive: archive({ a: 'archive/a-1' }) });
    janitor.track('archive/a-2.jpg');
    janitor.track('archive/a-3.jpg');

    await janitor.afterSave({ archive: archive({ a: 'archive/a-3' }) });
    expect(prune.mock.calls[0]?.[0]).toEqual([
      'archive/a-1.jpg',
      'archive/a-1.webp',
      'archive/a-2.avif',
      'archive/a-2.jpg',
      'archive/a-2.webp',
      // Derivado possível do upload que o estado salvo não usa (formats: webp).
      'archive/a-3.avif',
    ]);
  });

  it('apaga as cópias menores com o arquivo trocado e nunca as de quem ficou (#696)', async () => {
    const prune = vi.fn(async (keys: string[]) => ({ deleted: keys, kept: [], failed: [] }));
    const janitor = createMediaJanitor(prune);
    const withCopies = (keys: Record<string, string>, copied: string[]) => {
      const manifest = archive(keys);
      for (const id of copied) {
        const item = manifest.items[id];
        if (item) {
          item.copies = [{ width: 320, key: `${item.key}-320w-mk1.webp` }];
        }
      }
      return manifest;
    };
    const before = withCopies({ a: 'archive/a-1', b: 'archive/b-1' }, ['a', 'b']);
    janitor.reset({ archive: before });
    // Salvar sem mexer na imagem não apaga nada.
    await janitor.afterSave({ archive: before });
    expect(prune).not.toHaveBeenCalled();
    await janitor.afterSave({
      archive: withCopies({ a: 'archive/a-2', b: 'archive/b-1' }, ['b']),
    });
    expect(prune).toHaveBeenCalledWith([
      'archive/a-1-320w-mk1.webp',
      'archive/a-1.jpg',
      'archive/a-1.webp',
    ]);
  });

  it('does not call the server when nothing left the document', async () => {
    const prune = vi.fn();
    const janitor = createMediaJanitor(prune);
    janitor.reset({ archive: archive({ a: 'archive/a-1' }) });
    expect(await janitor.afterSave({ archive: archive({ a: 'archive/a-1' }) })).toEqual([]);
    expect(prune).not.toHaveBeenCalled();
  });

  it('keeps what failed and retries it on the next save', async () => {
    const prune = vi
      .fn()
      .mockRejectedValueOnce(new Error('503'))
      .mockImplementation(async (keys: string[]) => ({ deleted: keys, kept: [], failed: [] }));
    const janitor = createMediaJanitor(prune);
    janitor.reset({ archive: archive({ a: 'archive/a-1' }) });
    const next = { archive: archive({ a: 'archive/a-2' }) };

    expect(await janitor.afterSave(next)).toEqual(['archive/a-1.jpg', 'archive/a-1.webp']);
    expect(await janitor.afterSave(next)).toEqual([]);
    expect(prune).toHaveBeenLastCalledWith(['archive/a-1.jpg', 'archive/a-1.webp']);
  });

  it('never prunes the sky when an old manifest with background is migrated (#34)', async () => {
    const prune = vi.fn(async (keys: string[]) => ({ deleted: keys, kept: [], failed: [] }));
    const janitor = createMediaJanitor(prune);
    const legacy = migrateColagensBackground({
      version: 1,
      catalog: 'colagens',
      order: ['a'],
      items: {
        a: {
          id: 'a',
          key: 'colagens/a',
          title: '',
          width: 1,
          height: 1,
        },
      },
      background: { key: 'colagens/colagem12', title: 'Céu', width: 1, height: 1, ext: 'png' },
    });
    janitor.reset({ colagens: legacy });
    expect(await janitor.afterSave({ colagens: legacy })).toEqual([]);
    expect(prune).not.toHaveBeenCalled();
  });
});
