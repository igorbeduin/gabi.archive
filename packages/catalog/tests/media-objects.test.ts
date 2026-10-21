import { describe, expect, it } from 'vitest';
import { droppedMediaKeys, mediaObjectKeys } from '../src/index';

const archive = {
  version: 1 as const,
  catalog: 'archive' as const,
  order: ['a', 'b'],
  items: {
    a: {
      id: 'a',
      key: 'archive/a',
      alt: '',
      title: '',
      date: '',
      width: 1,
      height: 1,
      ext: 'png' as const,
    },
    b: {
      id: 'b',
      key: 'archive/b-x1',
      alt: '',
      title: '',
      date: '',
      width: 1,
      height: 1,
      ext: 'jpg' as const,
      formats: ['webp' as const],
    },
  },
};

describe('mediaObjectKeys (#60)', () => {
  it('lists the fallback and the derivatives of each still', () => {
    const keys = mediaObjectKeys({ archive });
    expect([...keys].sort()).toEqual([
      'archive/a.avif',
      'archive/a.png',
      'archive/a.webp',
      'archive/b-x1.jpg',
      'archive/b-x1.webp',
    ]);
  });

  it('covers hover, case media, colagens and music', () => {
    const keys = mediaObjectKeys({
      directories: {
        branding: {
          version: 1,
          catalog: 'directory',
          category: 'branding',
          order: ['l'],
          items: {
            l: {
              id: 'l',
              slug: 'l',
              title: 'L',
              category: 'branding',
              hover: { key: 'hover/l-1.jpg' },
            },
          },
        },
      },
      cases: [
        {
          title: 'L',
          slug: 'l',
          category: 'branding',
          videoPreview: 'hover/l-1.jpg',
          media: [
            { type: 'image', src: 'showcase/l-01.png', alt: '', fullWidth: true, formats: [] },
            { type: 'video', src: 'videos/l.mp4', alt: '', fullWidth: true },
            { type: 'image', src: 'https://example.com/x.jpg', alt: '', fullWidth: true },
          ],
        },
      ],
      colagens: {
        version: 1,
        catalog: 'colagens',
        order: ['p'],
        items: {
          p: {
            id: 'p',
            key: 'colagens/p',
            alt: '',
            width: 1,
            height: 1,
            z: 0,
            rotation: 0,
            scale: 1,
          },
        },
      },
      music: {
        version: 1,
        catalog: 'music',
        mode: 'loop',
        order: ['t'],
        items: { t: { id: 't', key: 'music/t.mp3', title: 'T', ext: 'mp3' } },
      },
    });
    expect(keys).toContain('hover/l-1.jpg');
    expect(keys).toContain('hover/l-1.webp');
    expect(keys).toContain('showcase/l-01.png');
    expect(keys).not.toContain('showcase/l-01.webp');
    expect(keys).toContain('videos/l.mp4');
    expect(keys).toContain('colagens/p.png');
    expect(keys).toContain('colagens/p.webp');
    expect(keys).toContain('music/t.mp3');
    expect([...keys].some((key) => key.startsWith('http'))).toBe(false);
  });

  it('droppedMediaKeys is what the old state used and the new one does not', () => {
    const replaced = {
      ...archive,
      items: {
        ...archive.items,
        a: { ...archive.items.a, key: 'archive/a-x2', ext: 'jpg' as const },
      },
    };
    expect(droppedMediaKeys({ archive }, { archive: replaced })).toEqual([
      'archive/a.avif',
      'archive/a.png',
      'archive/a.webp',
    ]);
  });
});
