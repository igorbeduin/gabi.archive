import { describe, expect, it } from 'vitest';
import { parseColagensManifest } from '../src/index';

const emptyColagens = {
  version: 1 as const,
  catalog: 'colagens' as const,
  order: [] as string[],
  items: {},
};

const baseColagens = {
  version: 1 as const,
  catalog: 'colagens' as const,
  order: ['b', 'a'],
  items: {
    a: {
      id: 'a',
      key: 'colagens/a',
      alt: 'A',
      width: 10,
      height: 10,
      ext: 'jpg' as const,
    },
    b: {
      id: 'b',
      key: 'colagens/b.jpg',
      alt: 'B',
      width: 20,
      height: 20,
      ext: 'png' as const,
      z: 4,
      rotation: -12,
      scale: 1.25,
    },
  },
};

describe('parseColagensManifest', () => {
  it('parses an empty valid manifest', () => {
    const parsed = parseColagensManifest(emptyColagens);
    expect(parsed.catalog).toBe('colagens');
    expect(parsed.order).toEqual([]);
    expect(parsed.items).toEqual({});
  });

  it('accepts pieces with and without the old z, rotation and scale, and drops them (#305)', () => {
    const parsed = parseColagensManifest(baseColagens);
    for (const item of [parsed.items.a, parsed.items.b]) {
      expect(item).not.toHaveProperty('z');
      expect(item).not.toHaveProperty('rotation');
      expect(item).not.toHaveProperty('scale');
    }
    expect(parsed.items.b).toMatchObject({ id: 'b', title: 'B', width: 20, height: 20 });
  });

  it('keeps order and rejects a missing order id', () => {
    expect(parseColagensManifest(baseColagens).order).toEqual(['b', 'a']);
    expect(() =>
      parseColagensManifest({
        ...baseColagens,
        order: ['a', 'missing'],
      })
    ).toThrow(/missing id "missing"/);
  });

  it('fails when items[id] does not match the record key', () => {
    expect(() =>
      parseColagensManifest({
        ...baseColagens,
        items: {
          ...baseColagens.items,
          a: { ...baseColagens.items.a, id: 'other' },
        },
      })
    ).toThrow(/items\["a"\]\.id is "other"/);
  });

  it('fails when catalog is not colagens', () => {
    expect(() =>
      parseColagensManifest({
        ...baseColagens,
        catalog: 'archive',
      })
    ).toThrow();
  });
});
