import { describe, expect, it } from 'vitest';
import {
  COLAGENS_LEGACY_STORAGE_KEYS,
  COLAGENS_STACK_MAX,
  COLAGENS_STACK_MIN,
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

  it('limita z e stackTop à faixa 0–10000, inteiros (#306)', () => {
    const parse = (stackTop: unknown, z: unknown) =>
      parseCollagePlayPersist(
        JSON.stringify({
          v: 1,
          w: 800,
          h: 600,
          stackTop,
          pieces: [{ id: 'flor-suave', x: 0, y: 0, rotation: 0, z, moved: true }],
        })
      );

    // Enormes: presos ao teto, nunca `1e+300` no `z-index`.
    const huge = parse(1e300, 1e300);
    expect(huge?.stackTop).toBe(COLAGENS_STACK_MAX);
    expect(huge?.pieces[0]?.z).toBe(COLAGENS_STACK_MAX);
    expect(COLAGENS_STACK_MAX).toBe(10000);

    // Negativos: presos ao piso.
    const negative = parse(-5, -1e9);
    expect(negative?.stackTop).toBe(COLAGENS_STACK_MIN);
    expect(negative?.pieces[0]?.z).toBe(COLAGENS_STACK_MIN);
    expect(COLAGENS_STACK_MIN).toBe(0);

    // Não inteiros: arredondados (`z-index` só aceita inteiro).
    const fractional = parse(22.6, 21.4);
    expect(fractional?.stackTop).toBe(23);
    expect(fractional?.pieces[0]?.z).toBe(21);

    // Dentro da faixa: intactos; fora de número, o default de sempre.
    const sane = parse(10000, 0);
    expect(sane?.stackTop).toBe(10000);
    expect(sane?.pieces[0]?.z).toBe(0);
    const junk = parse('9e9', '9e9');
    expect(junk?.stackTop).toBe(20);
    expect(junk?.pieces[0]?.z).toBeUndefined();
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
