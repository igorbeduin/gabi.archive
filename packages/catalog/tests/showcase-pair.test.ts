import { describe, expect, it } from 'vitest';
import {
  pairsWithNext,
  parseShowcaseCase,
  ShowcaseCaseSchema,
  type ShowcaseItem,
  showcasePairError,
  showcasePairGrow,
  showcaseRows,
} from '../src/index';

/** Duas mídias lado a lado no case (#725): `pairWithNext` opcional, nunca três numa linha. */

const base = { title: 'S2 Studio', slug: 's2-studio', category: 'trabalhos' as const };
const image = (src: string, pairWithNext?: boolean): ShowcaseItem => ({
  type: 'image',
  src: `showcase/${src}.jpg`,
  ...(pairWithNext ? { pairWithNext } : {}),
});
const video = (src: string, pairWithNext?: boolean): ShowcaseItem => ({
  type: 'video',
  src: `showcase/${src}.mp4`,
  ...(pairWithNext ? { pairWithNext } : {}),
});
const text: ShowcaseItem = { type: 'text', text: 'Ficha' };

describe('ShowcaseCaseSchema: pairWithNext (#725)', () => {
  it('aceita um par de duas mídias e guarda o campo', () => {
    const parsed = parseShowcaseCase({ ...base, media: [video('a', true), image('b'), text] });
    expect(parsed.media[0]).toMatchObject({ type: 'video', pairWithNext: true });
    expect(parsed.media[1]).not.toHaveProperty('pairWithNext');
  });

  it('recusa três mídias na mesma linha', () => {
    expect(() =>
      parseShowcaseCase({ ...base, media: [image('a', true), image('b', true), image('c')] })
    ).toThrow(/no máximo duas mídias por linha/);
  });

  it('recusa um par sem mídia logo depois (fim da lista ou bloco de texto)', () => {
    expect(() => parseShowcaseCase({ ...base, media: [image('a'), image('b', true)] })).toThrow(
      /pairWithNext precisa de uma mídia logo depois/
    );
    expect(() => parseShowcaseCase({ ...base, media: [image('a', true), text] })).toThrow(
      /pairWithNext precisa de uma mídia logo depois/
    );
  });

  it('dois pares seguidos são duas linhas de duas, não uma de quatro', () => {
    const media = [image('a', true), image('b'), image('c', true), image('d')];
    expect(showcasePairError(media)).toBeNull();
    expect(showcaseRows(media).map((row) => row.length)).toEqual([2, 2]);
  });

  it('aceita o documento antigo, sem o campo, uma mídia por linha', () => {
    const old = {
      ...base,
      description: 'Só SEO',
      media: [
        {
          type: 'image',
          src: 'showcase/s2-01.jpg',
          alt: 'antigo',
          fullWidth: true,
          width: 10,
          height: 20,
        },
        { type: 'video', src: 'showcase/s2-02.mp4' },
        { type: 'text', text: 'Ficha' },
      ],
      videoPreview: 'hover/s2-studio.jpg',
    };
    const parsed = parseShowcaseCase(old);
    expect(JSON.stringify(parsed)).not.toContain('pairWithNext');
    expect(showcaseRows(parsed.media).map((row) => row.length)).toEqual([1, 1, 1]);
  });

  it('o erro aponta o item no path, para o log do 503', () => {
    const result = ShowcaseCaseSchema.safeParse({
      ...base,
      media: [image('a'), image('b', true), image('c', true), image('d')],
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0].path).toEqual(['media', 2]);
    expect(showcasePairError([image('a'), image('b', true)])).toEqual({
      index: 1,
      message: 'pairWithNext precisa de uma mídia logo depois',
    });
  });
});

describe('showcaseRows (#725)', () => {
  it('junta o par numa linha e deixa o resto uma linha por item, na ordem', () => {
    const media = [image('a'), video('b', true), image('c'), text, image('d')];
    expect(showcaseRows(media).map((row) => row.map((item) => item.type))).toEqual([
      ['image'],
      ['video', 'image'],
      ['text'],
      ['image'],
    ]);
  });
});

describe('pairsWithNext e showcasePairGrow (#725)', () => {
  it('só a mídia ligada e seguida de outra mídia abre o par', () => {
    const media = [image('a', true), image('b'), image('c', true), text, video('d', true)];
    expect([0, 1, 2, 3, 4].map((i) => pairsWithNext(media, i))).toEqual([
      true,
      false,
      false,
      false,
      false,
    ]);
  });

  it('cada mídia ocupa a própria proporção; sem medidas, metade e metade', () => {
    expect(showcasePairGrow({ width: 1080, height: 1920 })).toBeCloseTo(0.5625);
    expect(showcasePairGrow({ width: 1080, height: 1080 })).toBe(1);
    expect(showcasePairGrow({})).toBe(1);
    expect(showcasePairGrow({ width: 1080 })).toBe(1);
  });
});
