import { describe, expect, it } from 'vitest';
import { unionRect } from '../../src/lib/hover-contrast';

describe('unionRect', () => {
  it('returns null when every control is hidden (0×0)', () => {
    expect(unionRect([])).toBeNull();
    expect(unionRect([{ x: 0, y: 0, width: 0, height: 0 }])).toBeNull();
  });

  it('covers voltar and the music player stacked in the corner', () => {
    const voltar = { x: 1800, y: 24, width: 90, height: 20 };
    const music = { x: 1780, y: 60, width: 110, height: 18 };
    expect(unionRect([voltar, music])).toEqual({ x: 1780, y: 24, width: 110, height: 54 });
  });

  it('ignores a hidden player and samples only voltar', () => {
    const voltar = { x: 1800, y: 24, width: 90, height: 20 };
    const hiddenMusic = { x: 0, y: 0, width: 0, height: 0 };
    expect(unionRect([voltar, hiddenMusic])).toEqual(voltar);
  });
});
