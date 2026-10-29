import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  isSrcsetSafeMediaKey,
  parseArchiveManifest,
  parseColagensManifest,
  parseDirectoryManifest,
  parseMusicManifest,
} from '../src/index';

// O schema do Acervo e das Colagens (#197), do hover dos diretórios e da playlist (#203) recusa key
// de mídia absoluta ou com separador de `srcset`.

const DB = join(import.meta.dirname, '..', 'db');
const BAD_KEYS = [
  'https://x.example/y.png',
  '//x.example/y.png',
  'colagens/a b',
  'colagens/a,b',
  'colagens/a, https://x.example/y',
  'colagens/../db.json',
  '/colagens/a',
  'outro/a',
  'colagens/a\tb',
];

const archiveWith = (key: string) => ({
  version: 1,
  catalog: 'archive',
  order: ['a'],
  items: { a: { id: 'a', key, alt: 'A', title: 'A', date: '2020', width: 10, height: 10 } },
});
const colagensWith = (key: string, backgroundKey = 'colagens/fundo') => ({
  version: 1,
  catalog: 'colagens',
  order: ['a'],
  items: { a: { id: 'a', key, alt: 'A', width: 10, height: 10 } },
  background: { key: backgroundKey, alt: 'fundo', width: 10, height: 10 },
});

const directoryWith = (key: string) => ({
  version: 1,
  catalog: 'directory',
  category: 'branding',
  order: ['a'],
  items: { a: { id: 'a', slug: 'a', title: 'A', category: 'branding', hover: { key } } },
});
const musicWith = (key: string) => ({
  version: 1,
  catalog: 'music',
  order: ['a'],
  items: { a: { id: 'a', key, title: 'A', duration: 1, ext: 'mp3' } },
});

describe('MediaKeySchema (#197, #203)', () => {
  it('isSrcsetSafeMediaKey aceita as keys do admin e do ingest', () => {
    for (const key of [
      'colagens/colagem-02',
      'colagens/peca-abc.png',
      'archive/aleste-cartaz2-2026',
      'hover/aurora-abc.mp4',
      'videos/aurora.webm',
      'music/a-abc.mp3',
    ]) {
      expect(isSrcsetSafeMediaKey(key), key).toBe(true);
    }
    for (const key of BAD_KEYS) {
      expect(isSrcsetSafeMediaKey(key), key).toBe(false);
    }
  });

  it('recusa a key ruim no Acervo, nas peças e no fundo das Colagens', () => {
    for (const key of BAD_KEYS) {
      expect(() => parseArchiveManifest(archiveWith(key)), key).toThrow(/key de mídia inválida/);
      expect(() => parseColagensManifest(colagensWith(key)), key).toThrow(/key de mídia inválida/);
      expect(() => parseColagensManifest(colagensWith('colagens/a', key)), key).toThrow(
        /key de mídia inválida/
      );
    }
    expect(parseArchiveManifest(archiveWith('archive/a')).items.a.key).toBe('archive/a');
    expect(parseColagensManifest(colagensWith('colagens/a')).items.a.key).toBe('colagens/a');
  });

  it('recusa a key ruim no hover dos diretórios e na playlist (#203)', () => {
    for (const key of BAD_KEYS) {
      expect(() => parseDirectoryManifest(directoryWith(key)), key).toThrow(
        /key de mídia inválida/
      );
      expect(() => parseMusicManifest(musicWith(key)), key).toThrow(/key de mídia inválida/);
    }
    expect(parseDirectoryManifest(directoryWith('hover/a.jpg')).items.a.hover.key).toBe(
      'hover/a.jpg'
    );
    expect(parseMusicManifest(musicWith('music/a-abc.mp3')).items.a.key).toBe('music/a-abc.mp3');
  });

  it('os dados do mirror continuam válidos', () => {
    const read = (name: string) => JSON.parse(readFileSync(join(DB, name), 'utf8'));
    expect(() => parseArchiveManifest(read('archive.manifest.json'))).not.toThrow();
    expect(() => parseColagensManifest(read('colagens.manifest.json'))).not.toThrow();
    expect(() => parseDirectoryManifest(read('branding.manifest.json'))).not.toThrow();
    expect(() => parseDirectoryManifest(read('trabalhos.manifest.json'))).not.toThrow();
  });
});
