import { describe, expect, it } from 'vitest';
import {
  listArchiveEntries,
  listDirectoryEntries,
  parseArchiveManifest,
  parseDirectoryManifest,
  resolveMediaUrl,
} from '../../src/lib/storage';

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
});

describe('resolveMediaUrl', () => {
  it('prefixes /images/ when no base URL', () => {
    expect(resolveMediaUrl('archive/a.jpg', '')).toBe('/images/archive/a.jpg');
  });

  it('joins PUBLIC_MEDIA_BASE_URL style base', () => {
    expect(resolveMediaUrl('archive/a.jpg', 'https://cdn.example')).toBe(
      'https://cdn.example/archive/a.jpg'
    );
  });

  it('passes through absolute https keys', () => {
    expect(resolveMediaUrl('https://cdn.example/x.jpg', 'https://ignored')).toBe(
      'https://cdn.example/x.jpg'
    );
  });
});

describe('materialize lists', () => {
  it('listArchiveEntries follows order, not items insertion', () => {
    const entries = listArchiveEntries(parseArchiveManifest(baseArchive), '');
    expect(entries.map((e) => e.title)).toEqual(['B', 'A']);
    expect(entries[0].src).toBe('/images/archive/b.jpg');
  });

  it('listDirectoryEntries follows order and resolves hover keys', () => {
    const entries = listDirectoryEntries(parseDirectoryManifest(baseDirectory), '');
    expect(entries.map((e) => e.slug)).toEqual(['second', 'first']);
    expect(entries[0].videoSrc).toBe('/images/hover/second.jpg');
  });
});
