import { describe, expect, it } from 'vitest';
import {
  clearHomeCollagePersist,
  HOME_COLLAGE_DEFAULT_ITEMS,
  HOME_COLLAGE_STORAGE_KEY,
  HOME_SECTION_DEFAULTS,
  mergeHomeCollageItems,
  mergeHomeTexts,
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
    // Retrato do Figma: 869,42 × 869,42 girado 5,25°, centrado na caixa 945 × 945 em (497, −7)
    // (#352, #375).
    expect(HOME_COLLAGE_DEFAULT_ITEMS.main).toMatchObject({
      x: 535.19,
      y: 30.89,
      scale: 1,
      rotation: 5.25,
      z: 50,
    });
  });

  it('a coluna padrão soma o quadro de 1920 × 1080 do Figma (#352)', () => {
    const { stage, hint, nav } = HOME_SECTION_DEFAULTS;
    expect(stage.width).toBe(1920);
    expect([stage.height, hint.height, nav.height]).toEqual([866, 72, 142]);
    expect(stage.height + hint.height + nav.height).toBe(1080);
    expect([stage.y, hint.y, nav.y]).toEqual([0, 0, 0]);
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

  it('parses texts by id, clamps copy, and validates enums', () => {
    const parsed = parseHomeCollagePersist(
      JSON.stringify({
        v: 1,
        items: {},
        texts: {
          hint: {
            id: 'ignored',
            text: 'a'.repeat(600),
            textSize: 'lg',
            fontWeight: 'bold',
            fontFamily: 'pixel',
            italic: true,
          },
          navLabel: {
            id: 'navLabel',
            text: 'Arquivo',
            textSize: 'nope',
            fontWeight: 'heavy',
            fontFamily: 'comic',
            italic: 'yes',
          },
        },
      })
    );
    expect(parsed?.texts?.hint).toMatchObject({
      id: 'hint',
      text: 'a'.repeat(500),
      textSize: 'lg',
      fontWeight: 'bold',
      fontFamily: 'pixel',
      italic: true,
    });
    expect(parsed?.texts?.navLabel).toMatchObject({
      id: 'navLabel',
      text: 'Arquivo',
      textSize: 'xs',
      fontWeight: 'regular',
      fontFamily: 'body',
      italic: false,
    });
  });

  it('merges one text id without overwriting another', () => {
    const existing = parseHomeCollagePersist(
      JSON.stringify({
        v: 1,
        items: { main: { id: 'main', x: 1, y: 2 } },
        sections: {
          hint: { id: 'hint', y: 0, height: 56, background: '#c6e4ff' },
        },
        texts: {
          hint: {
            id: 'hint',
            text: 'hint copy',
            textSize: 'xs',
            fontWeight: 'regular',
            fontFamily: 'body',
            italic: false,
          },
          navLabel: {
            id: 'navLabel',
            text: 'keep me',
            textSize: 'sm',
            fontWeight: 'bold',
            fontFamily: 'display',
            italic: true,
          },
        },
      })
    );

    const merged = mergeHomeTexts(existing, [
      {
        id: 'hint',
        text: 'updated hint',
        textSize: 'xl',
        fontWeight: 'bold',
        fontFamily: 'pixel',
        italic: true,
      },
    ]);

    expect(merged.items.main?.x).toBe(1);
    expect(merged.sections?.hint?.height).toBe(56);
    expect(merged.texts?.hint).toMatchObject({
      id: 'hint',
      text: 'updated hint',
      textSize: 'xl',
      fontFamily: 'pixel',
    });
    expect(merged.texts?.navLabel).toMatchObject({
      id: 'navLabel',
      text: 'keep me',
      fontFamily: 'display',
    });

    const itemsMerged = mergeHomeCollageItems(merged, [
      { id: 'main', x: 9, y: 8, scale: 1, rotation: 0, z: 1 },
    ]);
    expect(itemsMerged.texts?.navLabel?.text).toBe('keep me');
    expect(itemsMerged.items.main?.x).toBe(9);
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
