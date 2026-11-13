import { describe, expect, it } from 'vitest';
import {
  DEFAULT_R2_MEDIA_BASE,
  getManifestBaseUrl,
  getMediaBaseUrl,
  isR2Active,
  listArchiveEntries,
  listColagensEntries,
  listDirectoryEntries,
  migrateColagensBackground,
  parseArchiveManifest,
  parseColagensManifest,
  parseDirectoryManifest,
  parseShowcaseCase,
  resolveMediaImageUrl,
  resolveMediaUrl,
} from '../src/index';

const baseArchive = {
  version: 1 as const,
  catalog: 'archive' as const,
  order: ['b', 'a'],
  items: {
    a: {
      id: 'a',
      key: 'archive/a.jpg',
      alt: 'A',
      title: 'A',
      date: '2020',
      width: 10,
      height: 10,
      ext: 'jpg' as const,
    },
    b: {
      id: 'b',
      key: 'archive/b.jpg',
      alt: 'B',
      title: 'B',
      date: '2021',
      width: 20,
      height: 20,
      ext: 'jpg' as const,
    },
  },
};

const baseDirectory = {
  version: 1 as const,
  catalog: 'directory' as const,
  category: 'branding' as const,
  order: ['second', 'first'],
  items: {
    first: {
      id: 'first',
      slug: 'first',
      title: 'First',
      category: 'branding' as const,
      hover: { key: 'hover/first.jpg' },
    },
    second: {
      id: 'second',
      slug: 'second',
      title: 'Second',
      category: 'branding' as const,
      hover: { key: 'hover/second.jpg' },
    },
  },
};

const baseShowcase = {
  title: 'Leticila Piercer',
  slug: 'leticia-piercer',
  category: 'branding' as const,
  description: 'Identidade visual completa',
  media: [
    {
      type: 'image' as const,
      src: 'showcase/leticia-piercer-01.png',
      alt: 'Monograma LL',
      fullWidth: true,
      width: 1920,
      height: 1080,
    },
  ],
  videoPreview: 'hover/leticia-piercer.jpg',
};

describe('storage catalog schemas', () => {
  it('fails parse when order references a missing id', () => {
    expect(() =>
      parseArchiveManifest({
        ...baseArchive,
        order: ['a', 'missing'],
      })
    ).toThrow(/missing id "missing"/);
  });

  it('fails parse when directory item category mismatches manifest', () => {
    expect(() =>
      parseDirectoryManifest({
        ...baseDirectory,
        items: {
          ...baseDirectory.items,
          first: { ...baseDirectory.items.first, category: 'trabalhos' },
        },
      })
    ).toThrow(/category "trabalhos"/);
  });

  it('parses valid manifests', () => {
    expect(parseArchiveManifest(baseArchive).order).toEqual(['b', 'a']);
    expect(parseDirectoryManifest(baseDirectory).category).toBe('branding');
  });

  it('parses valid showcase cases', () => {
    const parsed = parseShowcaseCase(baseShowcase);
    expect(parsed.title).toBe('Leticila Piercer');
    expect(parsed.media).toHaveLength(1);
    expect(parsed.media[0].type).toBe('image');
  });

  it('fails parse on invalid showcase case', () => {
    expect(() =>
      parseShowcaseCase({
        ...baseShowcase,
        category: 'invalid-category',
      })
    ).toThrow();
  });
});

describe('R2 base and status helpers', () => {
  it('returns DEFAULT_R2_MEDIA_BASE when no env override', () => {
    expect(DEFAULT_R2_MEDIA_BASE).toBe('https://pub-6921d3c03c0a4b3ba78f8d782cb25163.r2.dev');
    expect(getMediaBaseUrl()).toBe('https://pub-6921d3c03c0a4b3ba78f8d782cb25163.r2.dev');
    expect(isR2Active()).toBe(true);
  });

  it('derives manifest base from the media CDN when PUBLIC_MEDIA_MANIFEST_BASE is unset', () => {
    expect(getManifestBaseUrl()).toBe(
      'https://pub-6921d3c03c0a4b3ba78f8d782cb25163.r2.dev/catalogs'
    );
  });
});

describe('resolveMediaUrl', () => {
  it('an empty base URL means the R2 bucket, never a local /images/ path (#48)', () => {
    expect(resolveMediaUrl('archive/a.jpg', '')).toBe(
      'https://pub-6921d3c03c0a4b3ba78f8d782cb25163.r2.dev/archive/a.jpg'
    );
    expect(resolveMediaUrl('/hover/langart.jpg', '')).toBe(
      'https://pub-6921d3c03c0a4b3ba78f8d782cb25163.r2.dev/hover/langart.jpg'
    );
  });

  it('joins custom base URL when passed', () => {
    expect(resolveMediaUrl('archive/a.jpg', 'https://cdn.example')).toBe(
      'https://cdn.example/archive/a.jpg'
    );
    expect(resolveMediaUrl('hover/langart.jpg', 'https://cdn.example/')).toBe(
      'https://cdn.example/hover/langart.jpg'
    );
    expect(resolveMediaUrl('/showcase/case-01.png', 'https://cdn.example')).toBe(
      'https://cdn.example/showcase/case-01.png'
    );
  });

  it('resolves remote assets to R2 bucket by default', () => {
    const archiveUrl = resolveMediaUrl('archive/ph-01.jpg');
    expect(archiveUrl).toBe(
      'https://pub-6921d3c03c0a4b3ba78f8d782cb25163.r2.dev/archive/ph-01.jpg'
    );

    const hoverUrl = resolveMediaUrl('hover/langart.jpg');
    expect(hoverUrl).toBe('https://pub-6921d3c03c0a4b3ba78f8d782cb25163.r2.dev/hover/langart.jpg');

    const showcaseUrl = resolveMediaUrl('showcase/case-01.png');
    expect(showcaseUrl).toBe(
      'https://pub-6921d3c03c0a4b3ba78f8d782cb25163.r2.dev/showcase/case-01.png'
    );
  });

  it('passes through absolute https keys', () => {
    expect(resolveMediaUrl('https://cdn.example/x.jpg', 'https://ignored')).toBe(
      'https://cdn.example/x.jpg'
    );
  });

  it('throws on empty key', () => {
    expect(() => resolveMediaUrl('')).toThrow(/empty key/);
    expect(() => resolveMediaUrl('   ')).toThrow(/empty key/);
  });
});

describe('resolveMediaImageUrl', () => {
  it('appends ext when the key is a stem', () => {
    expect(resolveMediaImageUrl('archive/ph-cavalo-01', 'jpg')).toBe(
      'https://pub-6921d3c03c0a4b3ba78f8d782cb25163.r2.dev/archive/ph-cavalo-01.jpg'
    );
  });

  it('leaves a key that already has an extension intact', () => {
    expect(resolveMediaImageUrl('hover/langart.jpg', 'webp')).toBe(
      'https://pub-6921d3c03c0a4b3ba78f8d782cb25163.r2.dev/hover/langart.jpg'
    );
  });

  it('defaults missing ext to jpg', () => {
    expect(resolveMediaImageUrl('archive/ph-cavalo-01')).toBe(
      'https://pub-6921d3c03c0a4b3ba78f8d782cb25163.r2.dev/archive/ph-cavalo-01.jpg'
    );
  });
});

describe('materialize lists', () => {
  it('listArchiveEntries follows order and defaults to R2 URLs', () => {
    const entries = listArchiveEntries(parseArchiveManifest(baseArchive));
    expect(entries.map((e) => e.title)).toEqual(['B', 'A']);
    expect(entries[0].src).toBe(
      'https://pub-6921d3c03c0a4b3ba78f8d782cb25163.r2.dev/archive/b.jpg'
    );
  });

  it('listArchiveEntries supports a custom base URL', () => {
    const entries = listArchiveEntries(parseArchiveManifest(baseArchive), 'https://cdn.example');
    expect(entries.map((e) => e.title)).toEqual(['B', 'A']);
    expect(entries[0].src).toBe('https://cdn.example/archive/b.jpg');
  });

  it('listDirectoryEntries follows order and resolves hover keys to R2 by default', () => {
    const entries = listDirectoryEntries(parseDirectoryManifest(baseDirectory));
    expect(entries.map((e) => e.slug)).toEqual(['second', 'first']);
    expect(entries[0].videoSrc).toBe(
      'https://pub-6921d3c03c0a4b3ba78f8d782cb25163.r2.dev/hover/second.jpg'
    );
  });

  it('listDirectoryEntries supports a custom base URL', () => {
    const entries = listDirectoryEntries(
      parseDirectoryManifest(baseDirectory),
      'https://cdn.example'
    );
    expect(entries.map((e) => e.slug)).toEqual(['second', 'first']);
    expect(entries[0].videoSrc).toBe('https://cdn.example/hover/second.jpg');
  });

  it('listColagensEntries lists the AVIF and WebP that exist as sources (#192)', () => {
    const piece = (id: string, key: string, formats?: ('avif' | 'webp')[]) => ({
      id,
      key,
      alt: id,
      width: 10,
      height: 10,
      ext: 'png' as const,
      ...(formats ? { formats } : {}),
    });
    const manifest = parseColagensManifest({
      version: 1,
      catalog: 'colagens',
      order: ['stem', 'upload', 'webp'],
      items: {
        // Ingest: chave sem extensão, sem `formats` → os dois derivados.
        stem: piece('stem', 'colagens/stem'),
        // Admin: chave com extensão → nenhum derivado (só o PNG).
        upload: piece('upload', 'colagens/upload-abc.png'),
        webp: piece('webp', 'colagens/webp', ['webp']),
      },
    });
    // Key fora do formato seguro (espaço, vírgula): o schema já recusa (#197), e o site confere de
    // novo. Aqui ela entra pulando o parser, para provar a segunda camada: nenhuma fonte.
    manifest.order.push('weird');
    manifest.items.weird = {
      ...manifest.items.stem,
      id: 'weird',
      key: 'colagens/a, https://x.example/y',
    };
    const [stem, upload, webp, weird] = listColagensEntries(manifest, 'https://cdn.example');
    expect(stem?.sources).toEqual([
      { srcset: 'https://cdn.example/colagens/stem.avif', type: 'image/avif' },
      { srcset: 'https://cdn.example/colagens/stem.webp', type: 'image/webp' },
    ]);
    expect(stem?.src).toBe('https://cdn.example/colagens/stem.png');
    expect(upload?.sources).toEqual([]);
    expect(upload?.src).toBe('https://cdn.example/colagens/upload-abc.png');
    expect(webp?.sources).toEqual([
      { srcset: 'https://cdn.example/colagens/webp.webp', type: 'image/webp' },
    ]);
    expect(weird?.sources).toEqual([]);
  });

  it('listColagensEntries resolves stem keys and keeps the backdrop out of the piece list', () => {
    const manifest = parseColagensManifest({
      version: 1,
      catalog: 'colagens',
      order: ['b', 'a'],
      background: {
        key: 'colagens/colagem12',
        alt: 'Céu',
        width: 100,
        height: 200,
        ext: 'png',
      },
      items: {
        a: {
          id: 'a',
          key: 'colagens/a',
          alt: 'A',
          width: 10,
          height: 20,
          ext: 'png',
          rotation: -8,
          scale: 1.2,
          z: 3,
        },
        b: {
          id: 'b',
          key: 'colagens/b.png',
          alt: 'B',
          width: 30,
          height: 40,
          ext: 'png',
        },
      },
    });

    const entries = listColagensEntries(manifest);
    // O `background` antigo (céu) entra como peça comum, no fim (#34).
    expect(entries.map((entry) => entry.id)).toEqual(['b', 'a', 'colagem12']);
    expect(entries[2]?.src).toBe(
      'https://pub-6921d3c03c0a4b3ba78f8d782cb25163.r2.dev/colagens/colagem12.png'
    );
    // Escala, giro e z antigos não chegam ao site (#305): o grid das janelas decide.
    expect(entries[1]).not.toHaveProperty('rotation');
    expect(entries[1]).not.toHaveProperty('scale');
    expect(entries[1]).not.toHaveProperty('z');
    expect(entries[1].src).toBe(
      'https://pub-6921d3c03c0a4b3ba78f8d782cb25163.r2.dev/colagens/a.png'
    );
    expect(entries[0].src).toBe(
      'https://pub-6921d3c03c0a4b3ba78f8d782cb25163.r2.dev/colagens/b.png'
    );
    expect(listColagensEntries(manifest, 'https://cdn.example')[1].src).toBe(
      'https://cdn.example/colagens/a.png'
    );
  });

  it('migrateColagensBackground turns the old sky backdrop into a piece (#34)', () => {
    const legacy = parseColagensManifest({
      version: 1,
      catalog: 'colagens',
      order: ['a'],
      items: { a: { id: 'a', key: 'colagens/a', alt: 'A', width: 1, height: 1 } },
      background: { key: 'colagens/colagem12', alt: 'Céu', width: 1080, height: 1080, ext: 'png' },
    });
    const migrated = migrateColagensBackground(legacy);
    expect(migrated.background).toBeUndefined();
    expect(migrated.order).toEqual(['a', 'colagem12']);
    expect(migrated.items.colagem12).toMatchObject({
      key: 'colagens/colagem12',
      ext: 'png',
    });
    expect(parseColagensManifest(migrated)).toEqual(migrated);
    // Chave com extensão: id sem a extensão.
    expect(
      migrateColagensBackground({
        ...legacy,
        background: { ...legacy.background, key: 'colagens/colagem12.png' } as never,
      }).order
    ).toContain('colagem12');
    // Já migrado ou sem fundo: nada muda.
    expect(migrateColagensBackground(migrated)).toBe(migrated);
  });
});
