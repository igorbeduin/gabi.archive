import { describe, expect, it } from 'vitest';
import { copiesSrcset } from '../../src/lib/media-copies';

/** `srcset` das cópias menores (#696). */
describe('copiesSrcset', () => {
  const full = { src: 'https://m.test/a.webp', width: 1080 };

  it('da menor para a maior, com o arquivo inteiro no fim e a largura real dele', () => {
    const copies = [
      { src: 'https://m.test/a-640.webp', width: 640 },
      { src: 'https://m.test/a-320.webp', width: 320 },
    ];
    expect(copiesSrcset(copies, full)).toBe(
      'https://m.test/a-320.webp 320w, https://m.test/a-640.webp 640w, https://m.test/a.webp 1080w'
    );
  });

  it('sem cópia menor que a peça (ou sem a largura dela), não há srcset', () => {
    expect(copiesSrcset(undefined, full)).toBeUndefined();
    expect(copiesSrcset([], full)).toBeUndefined();
    expect(copiesSrcset([{ src: 'x', width: 1080 }], full)).toBeUndefined();
    expect(
      copiesSrcset([{ src: 'x', width: 320 }], { src: 'y', width: undefined })
    ).toBeUndefined();
  });
});

describe('copiesSrcset com largura quebrada (#696)', () => {
  it('o descritor do arquivo inteiro é inteiro: `1080.5w` invalidaria o srcset', () => {
    expect(
      copiesSrcset([{ src: 'c', width: 320 }], { src: 'https://m.test/a.webp', width: 1080.4 })
    ).toBe('c 320w, https://m.test/a.webp 1080w');
  });
});
