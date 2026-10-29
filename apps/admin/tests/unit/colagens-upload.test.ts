import { listColagensEntries, parseColagensManifest } from '@gabi/catalog';
import { describe, expect, it, vi } from 'vitest';
import { uploadColagensPiece } from '../../src/lib/colagens-upload';

// #196 — a colagem enviada pelo admin ganha WebP: chave sem extensão e os `formats` que subiram.

function deps(encoded: Blob | null) {
  const keys: string[] = [];
  return {
    keys,
    upload: vi.fn(async (_file: File, key: string) => {
      keys.push(key);
    }),
    encode: vi.fn(async () => encoded),
  };
}

const png = new File([new Uint8Array([1, 2, 3])], 'Céu Azul.png', { type: 'image/png' });
const webp = new Blob([new Uint8Array([4])], { type: 'image/webp' });

describe('uploadColagensPiece', () => {
  it('sobe o fallback e o WebP no mesmo stem, e o site serve o WebP', async () => {
    const d = deps(webp);
    const piece = await uploadColagensPiece(png, 'Céu Azul', d);
    expect(piece.key).toMatch(/^colagens\/ceu-azul-[a-z0-9]+$/);
    expect(piece.ext).toBe('png');
    expect(piece.formats).toEqual(['webp']);
    expect(d.keys).toEqual([`${piece.key}.png`, `${piece.key}.webp`]);

    // O item que a board grava passa no schema e vira `<source type="image/webp">` no site.
    const manifest = parseColagensManifest({
      version: 1,
      catalog: 'colagens',
      order: ['ceu'],
      items: {
        ceu: { id: 'ceu', alt: 'céu', width: 10, height: 10, ...piece },
      },
    });
    const [entry] = listColagensEntries(manifest, 'https://cdn.example');
    expect(entry.src).toBe(`https://cdn.example/${piece.key}.png`);
    expect(entry.sources).toEqual([
      { srcset: `https://cdn.example/${piece.key}.webp`, type: 'image/webp' },
    ]);
  });

  it('sem codificador de WebP, grava `formats` vazio: o site usa só o PNG', async () => {
    const d = deps(null);
    const piece = await uploadColagensPiece(png, 'ceu', d);
    expect(piece.formats).toEqual([]);
    expect(d.keys).toEqual([`${piece.key}.png`]);
  });
});
