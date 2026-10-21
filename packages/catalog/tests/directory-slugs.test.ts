import { describe, expect, it } from 'vitest';
import { crossDirectorySlugConflicts, type DirectoryManifest, directorySlugs } from '../src/index';

function listing(category: 'branding' | 'trabalhos', slugs: string[]): DirectoryManifest {
  return {
    version: 1,
    catalog: 'directory',
    category,
    order: slugs.map((slug) => `id-${slug}`),
    items: Object.fromEntries(
      slugs.map((slug) => [
        `id-${slug}`,
        { id: `id-${slug}`, slug, title: slug, category, hover: { key: `hover/${slug}.jpg` } },
      ])
    ),
  };
}

describe('directory slugs (#61)', () => {
  it('lists the slugs of a listing, not the ids', () => {
    expect([...directorySlugs(listing('branding', ['langart', 'aflora']))]).toEqual([
      'langart',
      'aflora',
    ]);
    expect(directorySlugs(null).size).toBe(0);
  });

  it('finds the slugs present in both listings', () => {
    expect(
      crossDirectorySlugConflicts(
        listing('branding', ['langart', 'zeta', 'aflora']),
        listing('trabalhos', ['a-leste', 'zeta', 'aflora'])
      )
    ).toEqual(['aflora', 'zeta']);
  });

  it('is empty when the listings are disjoint or missing', () => {
    expect(
      crossDirectorySlugConflicts(
        listing('branding', ['langart']),
        listing('trabalhos', ['a-leste'])
      )
    ).toEqual([]);
    expect(crossDirectorySlugConflicts(listing('branding', ['langart']), undefined)).toEqual([]);
  });
});
