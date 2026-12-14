import { describe, expect, it } from 'vitest';
import {
  type ArchiveManifest,
  archiveFormatsOf,
  archiveVideoExt,
  isArchiveVideoKey,
  listArchiveEntries,
  mediaObjectKeys,
  parseArchiveManifest,
} from '../src/index';
import { planArchive } from '../src/ingest/plan-archive.ts';
import type { SourceFile } from '../src/ingest/types.ts';

/**
 * Vídeo no Acervo (#814), como principal e como auxiliar: a key é o próprio objeto, com `.mp4` ou
 * `.webm`, sem `ext`, `formats` nem `copies`. Manifesto antigo, só com imagens, continua igual.
 */

const BASE = 'https://media.test';

function manifestWith(item: Record<string, unknown>): ArchiveManifest {
  return parseArchiveManifest({
    version: 1,
    catalog: 'archive',
    order: ['favoritos'],
    items: {
      favoritos: {
        id: 'favoritos',
        key: 'archive/favoritos',
        title: { pt: 'Favoritos do Mês', en: 'Monthly Favourites' },
        date: '2026',
        width: 1080,
        height: 1350,
        ext: 'png',
        ...item,
      },
    },
  });
}

/** Principal em vídeo e auxiliares misturadas: o exemplo da issue (#814). */
const VIDEO_PIECE = {
  key: 'archive/favoritos-mk1.mp4',
  ext: undefined,
  width: 2162,
  height: 1350,
  images: [
    { key: 'archive/favoritos-aux-mk2', width: 1080, height: 1350, ext: 'jpg', formats: ['webp'] },
    { key: 'archive/favoritos-aux-mk3.webm', width: 1080, height: 1350 },
  ],
};

describe('ArchiveItemSchema — vídeo (#814)', () => {
  it('aceita a principal em vídeo, sem ext, e auxiliares de vídeo e de imagem', () => {
    const item = manifestWith(VIDEO_PIECE).items.favoritos;
    expect(item.key).toBe('archive/favoritos-mk1.mp4');
    expect(item.ext).toBeUndefined();
    expect(item.images?.map((image) => image.key)).toEqual([
      'archive/favoritos-aux-mk2',
      'archive/favoritos-aux-mk3.webm',
    ]);
  });

  it('o manifesto antigo, só com imagens, continua válido e igual', () => {
    const raw = {
      key: 'archive/favoritos',
      ext: 'png',
      formats: ['avif', 'webp'],
      images: [{ key: 'archive/favoritos-aux', width: 800, height: 600, ext: 'jpg' }],
    };
    const item = manifestWith(raw).items.favoritos;
    expect(item).toMatchObject(raw);
    expect(isArchiveVideoKey(item.key)).toBe(false);
  });

  it('vídeo não leva os campos de imagem parada, na principal nem na auxiliar', () => {
    for (const still of [
      { ext: 'jpg' },
      { formats: [] },
      { copies: [{ width: 320, key: 'archive/favoritos-mk1-320w-a1.webp' }] },
    ]) {
      expect(() => manifestWith({ key: 'archive/favoritos-mk1.mp4', ...still })).toThrow(
        /vídeo do Acervo/
      );
      expect(() =>
        manifestWith({
          images: [{ key: 'archive/favoritos-aux.webm', width: 1, height: 1, ...still }],
        })
      ).toThrow(/vídeo do Acervo/);
    }
  });

  it('recusa extensão de vídeo inválida no campo `ext` e auxiliar com extensão de imagem', () => {
    expect(() => manifestWith({ key: 'archive/favoritos', ext: 'mp4' })).toThrow();
    expect(() =>
      manifestWith({ images: [{ key: 'archive/favoritos-aux', width: 1, height: 1, ext: 'mp4' }] })
    ).toThrow();
    expect(() =>
      manifestWith({ images: [{ key: 'archive/favoritos-aux.png', width: 1, height: 1 }] })
    ).toThrow(/key de imagem auxiliar com extensão/);
  });

  it('só mp4 e webm são vídeo: outra extensão não vira vídeo', () => {
    expect(archiveVideoExt('archive/a.mp4')).toBe('mp4');
    expect(archiveVideoExt('archive/a.WEBM')).toBe('webm');
    for (const key of ['archive/a', 'archive/a.mov', 'archive/a.png', 'archive/a.mp4.jpg']) {
      expect(archiveVideoExt(key), key).toBeNull();
    }
  });

  it('vídeo não tem derivados', () => {
    expect(archiveFormatsOf({ key: 'archive/favoritos-mk1.mp4' })).toEqual([]);
    expect(archiveFormatsOf({ key: 'archive/favoritos' })).toEqual(['avif', 'webp']);
  });
});

describe('listArchiveEntries — vídeo (#814)', () => {
  it('marca a principal e cada auxiliar como imagem ou vídeo, com a URL inteira do vídeo', () => {
    const [entry] = listArchiveEntries(manifestWith(VIDEO_PIECE), BASE, 'pt');
    expect(entry).toMatchObject({
      kind: 'video',
      src: `${BASE}/archive/favoritos-mk1.mp4`,
      formats: [],
      width: 2162,
      height: 1350,
      alt: 'Favoritos do Mês',
    });
    expect(entry.ext).toBeUndefined();
    expect(entry.images).toEqual([
      {
        kind: 'image',
        src: `${BASE}/archive/favoritos-aux-mk2`,
        width: 1080,
        height: 1350,
        ext: 'jpg',
        formats: ['webp'],
      },
      {
        kind: 'video',
        src: `${BASE}/archive/favoritos-aux-mk3.webm`,
        width: 1080,
        height: 1350,
        ext: undefined,
        formats: [],
      },
    ]);
  });

  it('peça só de imagem continua `image`', () => {
    const [entry] = listArchiveEntries(manifestWith({}), BASE, 'pt');
    expect(entry.kind).toBe('image');
  });
});

describe('mediaObjectKeys — vídeo do Acervo (#814)', () => {
  it('conta a key do vídeo como o objeto, principal e auxiliar: a limpeza nunca o apaga', () => {
    const keys = mediaObjectKeys({ archive: manifestWith(VIDEO_PIECE) });
    for (const key of [
      'archive/favoritos-mk1.mp4',
      'archive/favoritos-aux-mk3.webm',
      'archive/favoritos-aux-mk2.jpg',
      'archive/favoritos-aux-mk2.webp',
    ]) {
      expect(keys).toContain(key);
    }
    // Nenhum fallback ou derivado inventado a partir do vídeo.
    expect([...keys].filter((key) => key.startsWith('archive/favoritos-mk1'))).toEqual([
      'archive/favoritos-mk1.mp4',
    ]);
    expect([...keys].filter((key) => key.startsWith('archive/favoritos-aux-mk3'))).toEqual([
      'archive/favoritos-aux-mk3.webm',
    ]);
  });
});

describe('planArchive — vídeo que o admin gravou (#814)', () => {
  const file = (relPath: string): SourceFile => ({
    relPath,
    fileName: relPath.split('/').pop() ?? relPath,
    width: 1080,
    height: 1350,
  });

  it('peça em vídeo que sai do Acervo leva o objeto do vídeo para as chaves descartadas', () => {
    const previous = manifestWith(VIDEO_PIECE);
    const plan = planArchive({ files: [file('nova.jpg')], previous });
    expect(plan.droppedKeys).toEqual(
      expect.arrayContaining(['archive/favoritos-mk1.mp4', 'archive/favoritos-aux-mk3.webm'])
    );
    expect(plan.droppedKeys.filter((key) => /\.(mp4|webm)\./.test(key))).toEqual([]);
  });
});
