// @vitest-environment node
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { beforeAll, describe, expect, it } from 'vitest';
import ArchiveItem from '../../src/components/ui/ArchiveItem/ArchiveItem.astro';
import ResponsiveImage from '../../src/components/ui/ResponsiveImage/ResponsiveImage.astro';

/**
 * #41 — um `<source>` que dá 404 quebra a imagem em vez de cair no `<img>`.
 * Só os derivados declarados em `formats` podem virar `<source>`.
 */
let container: AstroContainer;

beforeAll(async () => {
  container = await AstroContainer.create();
});

function sources(html: string): string[] {
  return [...html.matchAll(/<source srcset="([^"]+)"/g)].map((match) => match[1]);
}

function imgSrc(html: string): string | undefined {
  return html.match(/<img src="([^"]+)"/)?.[1];
}

describe('ResponsiveImage formats', () => {
  const base = { src: 'https://media.test/archive/flor', alt: 'flor' };

  it('defaults to avif + webp (what the ingest generates)', async () => {
    const html = await container.renderToString(ResponsiveImage, { props: base });
    expect(sources(html)).toEqual([
      'https://media.test/archive/flor.avif',
      'https://media.test/archive/flor.webp',
    ]);
  });

  it('emits only the declared derivative', async () => {
    const html = await container.renderToString(ResponsiveImage, {
      props: { ...base, ext: 'jpg', formats: ['webp'] },
    });
    expect(sources(html)).toEqual(['https://media.test/archive/flor.webp']);
    expect(imgSrc(html)).toBe('https://media.test/archive/flor.jpg');
  });

  it('emits no <source> with an empty list, keeping a webp fallback', async () => {
    const html = await container.renderToString(ResponsiveImage, {
      props: { ...base, ext: 'webp', formats: [] },
    });
    expect(sources(html)).toEqual([]);
    expect(imgSrc(html)).toBe('https://media.test/archive/flor.webp');
  });
});

describe('ArchiveItem formats', () => {
  const base = {
    src: 'https://media.test/archive/flor',
    alt: 'flor',
    title: 'Flor',
    date: '2026',
    ext: 'png' as const,
  };

  it('hands the lightbox an empty list instead of the default', async () => {
    const html = await container.renderToString(ArchiveItem, {
      props: { ...base, formats: [] },
    });
    // Atributo vazio: o lightbox lê "" e não cai no default `avif,webp`.
    expect(html).toMatch(/data-archive-formats(="")?[\s>]/);
    expect(html).not.toContain('data-archive-formats="avif');
    expect(sources(html)).toEqual([]);
  });

  it('passes the declared derivatives to the picture and the lightbox', async () => {
    const html = await container.renderToString(ArchiveItem, {
      props: { ...base, formats: ['webp'] },
    });
    expect(html).toContain('data-archive-formats="webp"');
    expect(sources(html)).toEqual(['https://media.test/archive/flor.webp']);
  });
});
