import { describe, expect, it } from 'vitest';
import {
  ARCHIVE_DESCRIPTION_MAX_LENGTH,
  ARCHIVE_LOCALIZED_PATHS,
  type ArchiveManifest,
  listArchiveEntries,
  mediaObjectKeys,
  normalizeLocalized,
  parseArchiveManifest,
} from '../src/index';
import { planArchive } from '../src/ingest/plan-archive.ts';
import type { SourceFile } from '../src/ingest/types.ts';

/**
 * Peça do Acervo com imagem principal, auxiliares e descrição (#417): o schema aceita os campos
 * novos sem exigi-los, o site os resolve, a limpeza conta as auxiliares e o ingest as preserva.
 */

const BASE = 'https://media.test';

function manifestWith(item: Record<string, unknown>): ArchiveManifest {
  return parseArchiveManifest({
    version: 1,
    catalog: 'archive',
    order: ['flor'],
    items: {
      flor: {
        id: 'flor',
        key: 'archive/flor',
        title: { pt: 'Flor', en: 'Flower' },
        date: '2026',
        width: 1080,
        height: 1350,
        ext: 'png',
        ...item,
      },
    },
  });
}

const images = [
  { key: 'archive/flor-aux-a1', width: 800, height: 600, ext: 'jpg', formats: ['webp'] },
  { key: 'archive/flor-aux-b2', width: 600, height: 900, ext: 'png' },
];

describe('ArchiveItemSchema — descrição e auxiliares (#417)', () => {
  it('aceita a peça antiga, sem descrição nem auxiliares', () => {
    const manifest = manifestWith({});
    expect(manifest.items.flor.description).toBeUndefined();
    expect(manifest.items.flor.images).toBeUndefined();
  });

  it('aceita descrição bilíngue e auxiliares', () => {
    const manifest = manifestWith({
      description: { pt: 'Uma flor.', en: 'A flower.' },
      images,
    });
    expect(manifest.items.flor.description).toEqual({ pt: 'Uma flor.', en: 'A flower.' });
    expect(manifest.items.flor.images).toHaveLength(2);
  });

  it('recusa descrição acima do limite, em qualquer idioma', () => {
    const tooLong = 'a'.repeat(ARCHIVE_DESCRIPTION_MAX_LENGTH + 1);
    const atLimit = 'a'.repeat(ARCHIVE_DESCRIPTION_MAX_LENGTH);
    expect(() => manifestWith({ description: atLimit })).not.toThrow();
    expect(() => manifestWith({ description: tooLong })).toThrow();
    expect(() => manifestWith({ description: { pt: 'ok', en: tooLong } })).toThrow();
  });

  it('recusa auxiliar com key fora do bucket ou que quebraria o srcset', () => {
    for (const key of [
      'https://evil.test/x',
      'archive/a b',
      'archive/a,b',
      '../db.json',
      'archive/flor-aux.png',
    ]) {
      expect(() => manifestWith({ images: [{ key, width: 1, height: 1 }] })).toThrow();
    }
  });

  it('a migração de idiomas também converte a descrição', () => {
    const manifest = manifestWith({ description: 'Só PT' });
    const { document } = normalizeLocalized(manifest, ARCHIVE_LOCALIZED_PATHS);
    expect(document.items.flor.description).toEqual({ pt: 'Só PT' });
  });
});

describe('listArchiveEntries — descrição e auxiliares (#417)', () => {
  it('devolve a descrição no idioma da página, com o PT quando falta o EN', () => {
    const manifest = manifestWith({ description: { pt: 'Uma flor.' }, images });
    expect(listArchiveEntries(manifest, BASE, 'pt')[0].description).toBe('Uma flor.');
    expect(listArchiveEntries(manifest, BASE, 'en')[0].description).toBe('Uma flor.');
    const both = manifestWith({ description: { pt: 'Uma flor.', en: 'A flower.' } });
    expect(listArchiveEntries(both, BASE, 'en')[0].description).toBe('A flower.');
  });

  it('resolve as auxiliares na ordem, com os derivados pela regra da principal', () => {
    const [entry] = listArchiveEntries(manifestWith({ images }), BASE, 'pt');
    expect(entry.images).toEqual([
      {
        kind: 'image',
        src: `${BASE}/archive/flor-aux-a1`,
        width: 800,
        height: 600,
        ext: 'jpg',
        formats: ['webp'],
      },
      {
        kind: 'image',
        src: `${BASE}/archive/flor-aux-b2`,
        width: 600,
        height: 900,
        ext: 'png',
        formats: ['avif', 'webp'],
      },
    ]);
  });

  it('peça antiga: descrição vazia e nenhuma auxiliar', () => {
    const [entry] = listArchiveEntries(manifestWith({}), BASE, 'pt');
    expect(entry.description).toBe('');
    expect(entry.images).toEqual([]);
  });
});

describe('mediaObjectKeys — auxiliares (#417)', () => {
  it('conta o fallback e os derivados de cada auxiliar, senão a limpeza as apagaria', () => {
    const keys = mediaObjectKeys({ archive: manifestWith({ images }) });
    for (const key of [
      'archive/flor.png',
      'archive/flor-aux-a1.jpg',
      'archive/flor-aux-a1.webp',
      'archive/flor-aux-b2.png',
      'archive/flor-aux-b2.avif',
      'archive/flor-aux-b2.webp',
    ]) {
      expect(keys).toContain(key);
    }
  });
});

describe('planArchive — preserva o que o admin gravou (#417, mesma classe da #91)', () => {
  const file = (relPath: string): SourceFile => ({
    relPath,
    fileName: relPath.split('/').pop() ?? relPath,
    width: 1080,
    height: 1350,
  });

  it('mantém descrição e auxiliares do manifesto anterior', () => {
    const previous = planArchive({ files: [file('flor.jpg')] }).manifest;
    previous.items.flor.description = { pt: 'Uma flor.', en: 'A flower.' };
    previous.items.flor.images = parseArchiveManifest(manifestWith({ images })).items.flor.images;

    const plan = planArchive({ files: [file('flor.jpg')], previous });

    expect(plan.manifest.items.flor.description).toEqual({ pt: 'Uma flor.', en: 'A flower.' });
    expect(plan.manifest.items.flor.images).toEqual(previous.items.flor.images);
    // As auxiliares continuam no catálogo: nenhuma delas sai como chave descartada.
    expect(plan.droppedKeys.filter((key) => key.includes('-aux-'))).toEqual([]);
  });

  it('peça que sai do Acervo leva as auxiliares junto para as chaves descartadas', () => {
    const previous = planArchive({ files: [file('flor.jpg'), file('nova.jpg')] }).manifest;
    previous.items.flor.images = parseArchiveManifest(manifestWith({ images })).items.flor.images;

    const plan = planArchive({ files: [file('nova.jpg')], previous });

    expect(plan.droppedKeys).toEqual(
      expect.arrayContaining(['archive/flor-aux-a1.jpg', 'archive/flor-aux-a1.webp'])
    );
  });

  it('peça sem nada do admin continua sem os campos novos', () => {
    const plan = planArchive({ files: [file('flor.jpg')] });
    expect(plan.manifest.items.flor).not.toHaveProperty('description');
    expect(plan.manifest.items.flor).not.toHaveProperty('images');
  });
});
