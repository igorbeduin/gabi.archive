import { describe, expect, it } from 'vitest';
import { pieceWheelGesture, WHEEL_LINE_PX, wheelDeltaPixels } from '../../src/lib/wheel-gesture';

const input = (over: Partial<WheelEventInit> & { deltaMode?: number } = {}) => ({
  deltaX: 0,
  deltaY: 0,
  deltaMode: 0,
  shiftKey: false,
  ctrlKey: false,
  metaKey: false,
  ...over,
});

describe('wheelDeltaPixels (#509)', () => {
  it('px fica px; linhas e páginas viram px', () => {
    expect(wheelDeltaPixels(100, 0, 900)).toBe(100);
    expect(wheelDeltaPixels(3, 1, 900)).toBe(3 * WHEEL_LINE_PX);
    expect(wheelDeltaPixels(1, 2, 900)).toBe(900);
  });
});

describe('pieceWheelGesture (#509)', () => {
  it('a roda sozinha gira: um dente para baixo = 15° no horário', () => {
    expect(pieceWheelGesture(input({ deltaY: 100 }), 900)).toEqual({ kind: 'rotate', degrees: 15 });
    expect(pieceWheelGesture(input({ deltaY: -100 }), 900)).toEqual({
      kind: 'rotate',
      degrees: -15,
    });
  });

  it('linhas (Firefox) e trackpad (deltas pequenos) giram proporcionalmente', () => {
    const lines = pieceWheelGesture(input({ deltaY: 3, deltaMode: 1 }), 900);
    expect(lines).toEqual({
      kind: 'rotate',
      degrees: expect.closeTo((3 * WHEEL_LINE_PX * 15) / 100, 10),
    });
    expect(pieceWheelGesture(input({ deltaY: 2 }), 900)).toEqual({
      kind: 'rotate',
      degrees: expect.closeTo(0.3, 5),
    });
  });

  it('Shift + roda muda o tamanho, inclusive com o delta chegando em deltaX', () => {
    expect(pieceWheelGesture(input({ shiftKey: true, deltaX: -100 }), 900)).toEqual({
      kind: 'scale',
      factor: expect.closeTo(1.1, 10),
    });
    expect(pieceWheelGesture(input({ shiftKey: true, deltaY: 100 }), 900)).toEqual({
      kind: 'scale',
      factor: expect.closeTo(1 / 1.1, 10),
    });
  });

  it('Ctrl/⌘ + roda e a pinça do trackpad (ctrlKey) mudam o tamanho', () => {
    expect(pieceWheelGesture(input({ ctrlKey: true, deltaY: -100 }), 900)?.kind).toBe('scale');
    expect(pieceWheelGesture(input({ metaKey: true, deltaY: -100 }), 900)?.kind).toBe('scale');
    expect(pieceWheelGesture(input({ ctrlKey: true, deltaY: -5 }), 900)).toEqual({
      kind: 'scale',
      factor: expect.closeTo(1.1 ** 0.05, 10),
    });
  });

  it('sem delta, nenhum gesto', () => {
    expect(pieceWheelGesture(input(), 900)).toBeNull();
    expect(pieceWheelGesture(input({ deltaX: 50 }), 900)).toBeNull();
  });
});
