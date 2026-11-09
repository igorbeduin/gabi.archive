import { describe, expect, it } from 'vitest';
import {
  COLAGENS_LEGACY_STORAGE_KEYS,
  COLAGENS_STORAGE_KEY,
  clearCollagePlayPersist,
  parseCollagePlayPersist,
  readCollagePlayPersist,
  writeCollagePlayPersist,
} from '../../src/components/ui/CollageEditable/collage-play-persist';

describe('collage play persist', () => {
  it('uses a namespaced key that does not collide with gabi-debug', () => {
    // :v3 desde o grid das janelas (#273); as chaves antigas são apagadas.
    expect(COLAGENS_STORAGE_KEY).toBe('gabi:colagens:v3');
    expect(COLAGENS_LEGACY_STORAGE_KEYS).toContain('gabi:colagens');
    // Arranjo do layout antigo (prancha da #34) não serve no grid (#273).
    expect(COLAGENS_LEGACY_STORAGE_KEYS).toContain('gabi:colagens:v2');
    expect(COLAGENS_STORAGE_KEY).not.toBe('gabi-debug');
  });

  it('parses a v1 snapshot and rejects junk', () => {
    const ok = parseCollagePlayPersist(
      JSON.stringify({
        v: 1,
        w: 800,
        h: 600,
        stackTop: 22,
        pieces: [{ id: 'flor-suave', x: 10, y: 20, rotation: -12, z: 21, moved: true }],
      })
    );
    expect(ok?.pieces[0]?.id).toBe('flor-suave');
    expect(ok?.pieces[0]?.moved).toBe(true);
    expect(ok?.pieces[0]?.z).toBe(21);
    expect(ok?.pieces[0]?.scale).toBeUndefined();

    const withScale = parseCollagePlayPersist(
      JSON.stringify({
        v: 1,
        w: 800,
        h: 600,
        stackTop: 22,
        pieces: [{ id: 'flor-suave', x: 10, y: 20, rotation: -12, scale: 1.4, moved: true }],
      })
    );
    expect(withScale?.pieces[0]?.scale).toBe(1.4);

    expect(parseCollagePlayPersist(null)).toBeNull();
    expect(parseCollagePlayPersist('{')).toBeNull();
    expect(parseCollagePlayPersist(JSON.stringify({ v: 2, pieces: [] }))).toBeNull();
  });

  it('reads and clears localStorage', () => {
    writeCollagePlayPersist(COLAGENS_STORAGE_KEY, {
      v: 1,
      w: 100,
      h: 100,
      stackTop: 20,
      pieces: [{ id: 'estrela', x: 1, y: 2, rotation: 18, moved: false }],
    });
    expect(readCollagePlayPersist(COLAGENS_STORAGE_KEY)?.pieces[0]?.id).toBe('estrela');
    clearCollagePlayPersist(COLAGENS_STORAGE_KEY);
    expect(readCollagePlayPersist(COLAGENS_STORAGE_KEY)).toBeNull();
  });
});
