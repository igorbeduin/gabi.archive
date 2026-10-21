import { describe, expect, it } from 'vitest';
import {
  type ArchiveManifest,
  type ColagensManifest,
  imageFormatsOf,
  listArchiveEntries,
  listColagensEntries,
  mediaObjectKeys,
  type ShowcaseCase,
  showcaseFallbackExt,
} from '../src/index';

const BASE = 'https://media.test';
const keyOf = (url: string) => url.replace(`${BASE}/`, '');
const stemOf = (url: string) => url.replace(/\.[^/.]+$/, '');

const archive: ArchiveManifest = {
  version: 1,
  catalog: 'archive',
  order: ['a', 'b', 'c'],
  items: {
    a: { id: 'a', key: 'archive/a', alt: '', title: '', date: '', width: 1, height: 1, ext: 'png' },
    b: {
      id: 'b',
      key: 'archive/b-x1',
      alt: '',
      title: '',
      date: '',
      width: 1,
      height: 1,
      ext: 'jpg',
      formats: ['webp'],
    },
    // Upload antigo do admin: chave com extensão, ext ausente.
    c: { id: 'c', key: 'archive/c.jpeg', alt: '', title: '', date: '', width: 1, height: 1 },
  },
};

const colagens: ColagensManifest = {
  version: 1,
  catalog: 'colagens',
  order: ['p', 'q', 'g'],
  items: {
    p: { id: 'p', key: 'colagens/p', alt: '', width: 1, height: 1, z: 0, rotation: 0, scale: 1 },
    q: {
      id: 'q',
      key: 'colagens/q',
      alt: '',
      width: 1,
      height: 1,
      ext: 'png',
      z: 0,
      rotation: 0,
      scale: 1,
    },
    g: {
      id: 'g',
      key: 'colagens/g-123.gif',
      alt: '',
      width: 1,
      height: 1,
      z: 0,
      rotation: 0,
      scale: 1,
    },
  },
};

const showcase: ShowcaseCase = {
  title: 'L',
  slug: 'l',
  category: 'branding',
  videoPreview: 'hover/l-1.jpg',
  media: [
    { type: 'image', src: 'showcase/l-01.PNG', alt: '', fullWidth: true },
    { type: 'image', src: 'showcase/l-02.jpeg', alt: '', fullWidth: true, formats: ['webp'] },
    { type: 'image', src: 'showcase/l-03', alt: '', fullWidth: true },
    { type: 'video', src: 'videos/l.mp4', alt: '', fullWidth: true },
    { type: 'gif', src: 'showcase/l.gif', alt: '', fullWidth: true },
    { type: 'image', src: 'https://example.com/x.jpg', alt: '', fullWidth: true },
  ],
};

describe('mediaObjectKeys (#60) — contrato com o que o site pede', () => {
  it('protege cada objeto que o Acervo pede (ArchiveItem → ResponsiveImage)', () => {
    const keys = mediaObjectKeys({ archive });
    for (const entry of listArchiveEntries(archive, BASE)) {
      const stem = keyOf(stemOf(entry.src));
      expect(keys).toContain(`${stem}.${entry.ext ?? 'jpg'}`);
      for (const format of entry.formats) {
        expect(keys).toContain(`${stem}.${format}`);
      }
    }
  });

  it('protege cada peça que o /colagens pede (resolveCatalogImageUrl)', () => {
    const keys = mediaObjectKeys({ colagens });
    for (const entry of listColagensEntries(colagens, BASE)) {
      expect(keys).toContain(keyOf(entry.src));
    }
    expect(keys).toContain('colagens/g-123.gif');
  });

  it('protege cada objeto que um case pede (ShowcaseMedia)', () => {
    const keys = mediaObjectKeys({ cases: [showcase] });
    for (const item of showcase.media.filter((media) => !media.src.startsWith('http'))) {
      if (item.type !== 'image') {
        expect(keys).toContain(item.src);
        continue;
      }
      const stem = stemOf(item.src);
      expect(keys).toContain(`${stem}.${showcaseFallbackExt(item.src)}`);
      for (const format of imageFormatsOf(item.formats)) {
        expect(keys).toContain(`${stem}.${format}`);
      }
    }
    expect(keys).toContain('hover/l-1.jpg');
    expect([...keys].some((key) => key.startsWith('http'))).toBe(false);
  });

  it('protege hover, música e a imagem de compartilhamento do bucket', () => {
    const keys = mediaObjectKeys({
      directories: {
        branding: {
          version: 1,
          catalog: 'directory',
          category: 'branding',
          order: ['projeto-abc'],
          items: {
            'projeto-abc': {
              id: 'projeto-abc',
              slug: 'aurora',
              title: 'A',
              category: 'branding',
              hover: { key: 'hover/aurora-1.jpg' },
            },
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
      ogImage: 'branding/og.jpg',
    });
    expect(keys).toContain('hover/aurora-1.jpg');
    expect(keys).toContain('music/t.mp3');
    expect(keys).toContain('branding/og.jpg');
    expect(mediaObjectKeys({ ogImage: '/images/og-default.jpg' }).size).toBe(0);
  });
});
