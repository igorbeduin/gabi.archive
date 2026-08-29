import { describe, expect, it } from 'vitest';
import {
  clearHomeCollagePersist,
  HOME_COLLAGE_DEFAULT_ITEMS,
  HOME_COLLAGE_STORAGE_KEY,
  mergeHomeCollageItems,
  parseHomeCollagePersist,
  readHomeCollagePersist,
  writeHomeCollagePersist,
} from '../../src/components/ui/CollageEditable/collage-home-persist';

describe('collage home persist', () => {
  it('uses a namespaced key separate from colagens', () => {
    expect(HOME_COLLAGE_STORAGE_KEY).toBe('gabi:home-collage');
    expect(HOME_COLLAGE_STORAGE_KEY).not.toBe('gabi:colagens');
  });

  it('ships build-time defaults for all Home sticker ids', () => {
    expect(Object.keys(HOME_COLLAGE_DEFAULT_ITEMS).sort()).toEqual([
      'chaveiro',
      'g',
      'main',
      'polaroid',
      'star-right-gif',
      'text-artista',
      'text-designer',
    ]);
    expect(HOME_COLLAGE_DEFAULT_ITEMS.main).toMatchObject({
      x: 577.5,
      y: 204.5,
      scale: 2.35,
      rotation: 7,
      z: 50,
    });
  });

  it('parses v1 items and rejects junk', () => {
    const ok = parseHomeCollagePersist(
      JSON.stringify({
        v: 1,
        items: {
          main: { id: 'main', x: 10, y: 20, scale: 1.1, rotation: 5, z: 22 },
        },
      })
    );
    expect(ok?.items.main?.z).toBe(22);
    expect(parseHomeCollagePersist(null)).toBeNull();
    expect(parseHomeCollagePersist('{')).toBeNull();
    expect(parseHomeCollagePersist(JSON.stringify({ v: 2, items: {} }))).toBeNull();
  });

  it('merges by id so absent DOM pieces stay in storage', () => {
    const merged = mergeHomeCollageItems(
      {
        v: 1,
        items: {
          main: { id: 'main', x: 1, y: 2, scale: 1, rotation: 0, z: 10 },
          g: { id: 'g', x: 10, y: 20, scale: 0.8, rotation: 5, z: 11 },
          polaroid: { id: 'polaroid', x: 30, y: 40, rotation: -3, z: 12 },
        },
      },
      [
        { id: 'main', x: 100, y: 200, scale: 1.2, rotation: 10, z: 25 },
        { id: 'hint', x: 5, y: 6, textSize: 'sm', fontWeight: 'regular', z: 8 },
      ]
    );

    expect(merged.items.main).toEqual({
      id: 'main',
      x: 100,
      y: 200,
      scale: 1.2,
      rotation: 10,
      z: 25,
    });
    expect(merged.items.g).toEqual({
      id: 'g',
      x: 10,
      y: 20,
      scale: 0.8,
      rotation: 5,
      z: 11,
    });
    expect(merged.items.polaroid).toEqual({
      id: 'polaroid',
      x: 30,
      y: 40,
      rotation: -3,
      z: 12,
    });
    expect(merged.items.hint).toEqual({
      id: 'hint',
      x: 5,
      y: 6,
      textSize: 'sm',
      fontWeight: 'regular',
      z: 8,
    });
  });

  it('parses layout sections and keeps them when merging sticker items', () => {
    const parsed = parseHomeCollagePersist(
      JSON.stringify({
        v: 1,
        items: {},
        sections: {
          stage: {
            id: 'stage',
            y: 12,
            height: 500,
            width: 1100,
            background: '#ff00aa',
          },
        },
      })
    );
    expect(parsed?.sections?.stage).toMatchObject({
      id: 'stage',
      y: 12,
      height: 500,
      width: 1100,
      background: '#ff00aa',
    });

    const merged = mergeHomeCollageItems(parsed, [
      { id: 'main', x: 1, y: 2, scale: 1, rotation: 0, z: 10 },
    ]);
    expect(merged.sections?.stage?.width).toBe(1100);
    expect(merged.items.main?.x).toBe(1);
  });

  it('reads and clears localStorage', () => {
    writeHomeCollagePersist(HOME_COLLAGE_STORAGE_KEY, {
      v: 1,
      items: {
        main: { id: 'main', x: 1, y: 2, z: 15 },
      },
    });
    expect(readHomeCollagePersist(HOME_COLLAGE_STORAGE_KEY)?.items.main?.id).toBe('main');
    clearHomeCollagePersist(HOME_COLLAGE_STORAGE_KEY);
    expect(readHomeCollagePersist(HOME_COLLAGE_STORAGE_KEY)).toBeNull();
  });
});
