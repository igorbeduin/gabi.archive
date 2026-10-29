import { describe, expect, it } from 'vitest';
import { resolveOgImage } from '../../src/lib/og-image';

// Imagem de OG do SeoHead (#183): nunca aponta para fora do site por um caminho do banco.
const SITE = 'https://gabi-archive.beduinigor.workers.dev';
const cdn = (key: string) => `https://cdn.example/${key}`;

describe('resolveOgImage', () => {
  it('URL absoluta fica; caminho do site resolve contra o site; chave vai pelo CDN', () => {
    expect(resolveOgImage('https://x.example/a.png', SITE, cdn)).toBe('https://x.example/a.png');
    expect(resolveOgImage('/images/og.png', SITE, cdn)).toBe(`${SITE}/images/og.png`);
    expect(resolveOgImage('showcase/a.jpg', SITE, cdn)).toBe('https://cdn.example/showcase/a.jpg');
  });

  it('protocolo relativo e variantes (//, /\\, tab, quebra de linha) não saem do site', () => {
    for (const raw of [
      '//evil.example/x.png',
      '///evil.example/x.png',
      '/\\evil.example/x.png',
      '/\t/evil.example/x.png',
      '/\n/evil.example/x.png',
    ]) {
      const url = new URL(resolveOgImage(raw, SITE, cdn));
      expect(url.origin, JSON.stringify(raw)).toBe(SITE);
      expect(url.pathname, JSON.stringify(raw)).toBe('/x.png');
    }
  });

  it('nem com dois saltos (o caminho que sobra também começa com //)', () => {
    for (const raw of [
      '//evil.example//evil2.example/x.png',
      '//a/\\evil2.example/x',
      '//a//\\evil2.example/x',
      '///a////b.example/x',
    ]) {
      expect(new URL(resolveOgImage(raw, SITE, cdn)).origin, JSON.stringify(raw)).toBe(SITE);
    }
  });
});
