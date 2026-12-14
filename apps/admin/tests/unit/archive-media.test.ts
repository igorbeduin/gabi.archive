import { type ArchiveItem, parseArchiveManifest } from '@gabi/catalog';
import { describe, expect, it, vi } from 'vitest';
import { checkMediaUpload } from '../../functions/lib/media-types';
import { archiveDialogMarkup, archiveRowMarkup } from '../../src/lib/archive-board';
import { extraImagesMarkup } from '../../src/lib/archive-extras';
import {
  ARCHIVE_FILE_ACCEPT,
  type ArchiveMediaDeps,
  applyArchiveMedia,
  uploadArchiveMedia,
} from '../../src/lib/archive-media';

/**
 * #814 — o Acervo aceita vídeo (MP4, WebM) como principal e como auxiliar: a key é o objeto, com a
 * extensão, sem `ext`, `formats` nem cópias; a imagem continua como antes (#41, #417).
 */

function deps(size = { width: 1080, height: 1350 }) {
  const keys: string[] = [];
  const kinds: string[] = [];
  const d: ArchiveMediaDeps = {
    upload: vi.fn(async (_file: File, key: string) => {
      keys.push(key);
    }),
    encode: vi.fn(async () => new Blob([new Uint8Array([1])], { type: 'image/webp' })),
    readSize: vi.fn(async (_file: File, kind: 'image' | 'video') => {
      kinds.push(kind);
      return size;
    }),
  };
  return { ...d, keys, kinds };
}

const mp4 = new File([new Uint8Array([0, 0, 0, 24])], 'FAVORITOS ABRIL.mp4', {
  type: 'video/mp4',
});

function piece(extra: Partial<ArchiveItem> = {}): ArchiveItem {
  return {
    id: 'favoritos',
    key: 'archive/favoritos',
    title: { pt: 'Favoritos do Mês' },
    date: '2026',
    width: 1080,
    height: 1350,
    ext: 'png',
    formats: ['webp'],
    copies: [{ width: 320, key: 'archive/favoritos-320w-a1.webp' }],
    ...extra,
  };
}

/** A peça passa no esquema do catálogo (o mesmo que o save e o site usam). */
function parsePiece(item: ArchiveItem) {
  return parseArchiveManifest({
    version: 1,
    catalog: 'archive',
    order: [item.id],
    items: { [item.id]: item },
  }).items[item.id];
}

describe('uploadArchiveMedia — vídeo (#814)', () => {
  it('um .mp4 como auxiliar sobe uma vez, na key com a extensão, sem ext nem formats', async () => {
    const d = deps({ width: 1080, height: 1350 });
    const { media, uploaded } = await uploadArchiveMedia(mp4, 'favoritos-aux', d);

    expect(media.key).toMatch(/^archive\/favoritos-aux-[a-z0-9]+\.mp4$/);
    expect(media).toEqual({ key: media.key, width: 1080, height: 1350 });
    expect(uploaded).toBe(media.key);
    expect(d.keys).toEqual([media.key]);
    expect(d.encode).not.toHaveBeenCalled();
    expect(d.kinds).toEqual(['video']);
    // A rota de upload aceita a key e grava o tipo de vídeo (nada afrouxado nela).
    expect(checkMediaUpload(media.key, mp4)).toEqual({ contentType: 'video/mp4' });

    // A peça com a auxiliar de vídeo passa no esquema.
    const item = piece({ images: [media] });
    expect(parsePiece(item).images).toEqual([media]);
  });

  it('WebM sem tipo (o navegador não sabe) também é vídeo', async () => {
    const webm = new File([new Uint8Array([1])], 'loop.webm', { type: '' });
    const { media } = await uploadArchiveMedia(webm, 'favoritos', deps());
    expect(media.key).toMatch(/^archive\/favoritos-[a-z0-9]+\.webm$/);
  });

  it('imagem continua como antes: key sem extensão, fallback e WebP no mesmo stem', async () => {
    const d = deps();
    const png = new File([new Uint8Array([1])], 'flor.png', { type: 'image/png' });
    const { media, uploaded } = await uploadArchiveMedia(png, 'flor', d);
    expect(media.key).toMatch(/^archive\/flor-[a-z0-9]+$/);
    expect(media).toMatchObject({ ext: 'png', formats: ['webp'] });
    expect(uploaded).toBe(`${media.key}.png`);
    expect(d.keys).toEqual([`${media.key}.png`, `${media.key}.webp`]);
    expect(d.kinds).toEqual(['image']);
  });

  it('recusa antes de subir o que não é imagem parada nem MP4/WebM', async () => {
    for (const file of [
      new File(['x'], 'x.mov', { type: 'video/quicktime' }),
      new File(['x'], 'x.gif', { type: 'image/gif' }),
      // Nome de vídeo com tipo de imagem: nem vídeo, nem imagem do Acervo.
      new File(['x'], 'x.mp4', { type: 'image/png' }),
    ]) {
      const d = deps();
      await expect(uploadArchiveMedia(file, 'x', d), file.name).rejects.toThrow(
        'Formato não aceito: use JPG, PNG, WebP, AVIF, MP4 ou WebM.'
      );
      expect(d.upload).not.toHaveBeenCalled();
    }
  });
});

describe('applyArchiveMedia — trocar o arquivo (#814)', () => {
  it('imagem → vídeo tira ext, formats e as cópias; a peça passa no esquema', () => {
    const item = piece();
    applyArchiveMedia(item, { key: 'archive/favoritos-mk1.mp4', width: 2162, height: 1350 });
    expect(item).not.toHaveProperty('ext');
    expect(item).not.toHaveProperty('formats');
    expect(item).not.toHaveProperty('copies');
    expect(parsePiece(item)).toMatchObject({ key: 'archive/favoritos-mk1.mp4', width: 2162 });
  });

  it('vídeo → imagem volta a gravar ext e formats', () => {
    const item = piece({ key: 'archive/favoritos-mk1.mp4', ext: undefined, formats: undefined });
    delete item.copies;
    applyArchiveMedia(item, {
      key: 'archive/favoritos-mk2',
      width: 10,
      height: 20,
      ext: 'jpg',
      formats: [],
    });
    expect(parsePiece(item)).toMatchObject({
      key: 'archive/favoritos-mk2',
      ext: 'jpg',
      formats: [],
    });
  });
});

describe('modal e tabela do Acervo com vídeo (#814)', () => {
  const video = piece({
    key: 'archive/favoritos-mk1.mp4',
    ext: undefined,
    formats: undefined,
    copies: undefined,
    images: [
      { key: 'archive/favoritos-aux-mk2.webm', width: 1080, height: 1350 },
      { key: 'archive/favoritos-aux-mk3', width: 800, height: 600, ext: 'jpg', formats: [] },
    ],
  });

  it('o campo do arquivo e o de auxiliar aceitam MP4 e WebM', () => {
    expect(ARCHIVE_FILE_ACCEPT.split(',')).toEqual(
      expect.arrayContaining(['image/jpeg', 'image/png', 'video/mp4', 'video/webm'])
    );
    const html = archiveDialogMarkup(video, [video.id]);
    expect(html).toContain(`accept="${ARCHIVE_FILE_ACCEPT}" data-field="file"`);
    expect(html).toContain(`accept="${ARCHIVE_FILE_ACCEPT}" data-field="extra-file"`);
    expect(extraImagesMarkup(video, () => '')).toContain(`accept="${ARCHIVE_FILE_ACCEPT}"`);
  });

  it('a miniatura do vídeo é um <video> parado, sem controles, com o título como nome', () => {
    const html = archiveDialogMarkup(video, [video.id]);
    const videos = [...html.matchAll(/<video [^>]*><\/video>/g)].map((m) => m[0]);
    expect(videos).toHaveLength(2);
    expect(videos[0]).toMatch(/src="[^"]+\/archive\/favoritos-mk1\.mp4"/);
    expect(videos[1]).toMatch(/src="[^"]+\/archive\/favoritos-aux-mk2\.webm"/);
    for (const tag of videos) {
      expect(tag).toContain('aria-label="Favoritos do Mês"');
      expect(tag).toContain('muted');
      expect(tag).toContain('preload="metadata"');
      expect(tag).not.toMatch(/\b(controls|autoplay)\b/);
    }
    // A auxiliar de imagem continua <img>; o nome do arquivo é a key do vídeo.
    expect(html).toMatch(/<img src="[^"]+\/archive\/favoritos-aux-mk3\.jpg"/);
    expect(html).toContain('<code data-file-name>favoritos-mk1.mp4</code>');
    // Na tabela, a mesma miniatura.
    expect(archiveRowMarkup(video, 1, false, false)).toMatch(
      /<video src="[^"]+\/archive\/favoritos-mk1\.mp4"/
    );
  });
});
