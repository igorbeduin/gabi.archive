import { describe, expect, it } from 'vitest';
import {
  listArchiveEntries,
  listColagensEntries,
  migrateColagensBackground,
  parseArchiveManifest,
  parseColagensManifest,
} from '../src/index';

// O alt de toda imagem de conteúdo é o título (#384): nunca é lido do manifesto.
describe('alt derivado do título (#384)', () => {
  const archive = parseArchiveManifest({
    version: 1,
    catalog: 'archive',
    order: ['cavalo', 'flor'],
    items: {
      cavalo: {
        id: 'cavalo',
        key: 'archive/cavalo',
        // Um alt gravado (formato antigo) e diferente do título não muda nada.
        alt: { pt: 'Alt antigo', en: 'Old alt' },
        title: { pt: 'Cavalo', en: 'Horse' },
        date: '2024',
        width: 10,
        height: 10,
      },
      flor: {
        id: 'flor',
        key: 'archive/flor',
        title: { pt: 'Flor', en: '' },
        date: '2024',
        width: 10,
        height: 10,
      },
    },
  });

  it('Acervo: o alt é o título em PT', () => {
    expect(listArchiveEntries(archive, 'https://m.test', 'pt').map((entry) => entry.alt)).toEqual([
      'Cavalo',
      'Flor',
    ]);
  });

  it('Acervo: o alt é o título em EN, com o PT de reserva', () => {
    expect(listArchiveEntries(archive, 'https://m.test', 'en').map((entry) => entry.alt)).toEqual([
      'Horse',
      'Flor',
    ]);
  });

  it('Colagens: o alt é o título da peça', () => {
    const colagens = parseColagensManifest({
      version: 1,
      catalog: 'colagens',
      order: ['a'],
      items: {
        a: { id: 'a', key: 'colagens/a', title: 'Colagem 02', width: 1, height: 1 },
      },
    });
    expect(listColagensEntries(colagens)[0]).toMatchObject({
      title: 'Colagem 02',
      alt: 'Colagem 02',
    });
  });
});

describe('schema das Colagens: título com o alt antigo de reserva (#384)', () => {
  it('lê o alt de um manifesto antigo como título', () => {
    const parsed = parseColagensManifest({
      version: 1,
      catalog: 'colagens',
      order: ['a'],
      items: { a: { id: 'a', key: 'colagens/a', alt: 'Céu', width: 1, height: 1 } },
    });
    expect(parsed.items.a.title).toBe('Céu');
    expect(parsed.items.a).not.toHaveProperty('alt');
  });

  it('o título gravado vence o alt antigo', () => {
    const parsed = parseColagensManifest({
      version: 1,
      catalog: 'colagens',
      order: ['a'],
      items: {
        a: { id: 'a', key: 'colagens/a', title: 'Colagem 02', alt: 'Velho', width: 1, height: 1 },
      },
    });
    expect(parsed.items.a.title).toBe('Colagem 02');
    expect(parsed.items.a).not.toHaveProperty('alt');
  });

  it('recusa uma peça sem título nem alt', () => {
    expect(() =>
      parseColagensManifest({
        version: 1,
        catalog: 'colagens',
        order: ['a'],
        items: { a: { id: 'a', key: 'colagens/a', width: 1, height: 1 } },
      })
    ).toThrow();
  });

  it('o fundo antigo (só com alt) vira peça com o título certo', () => {
    const parsed = parseColagensManifest({
      version: 1,
      catalog: 'colagens',
      order: [],
      items: {},
      background: { key: 'colagens/colagem12', alt: 'Céu', width: 1, height: 1 },
    });
    const migrated = migrateColagensBackground(parsed);
    expect(migrated.items.colagem12.title).toBe('Céu');
    expect(listColagensEntries(migrated)[0].alt).toBe('Céu');
  });
});
