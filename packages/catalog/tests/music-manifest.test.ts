import { describe, expect, it } from 'vitest';
import { DB_DOCUMENT, isSafeR2ObjectKey, MEDIA_PREFIXES } from '../src/db-paths';
import { buildDatabaseIndex } from '../src/ingest/build-index';
import { parseMusicManifest } from '../src/schemas';

const track = {
  id: 'happy-lullaby',
  key: 'music/happy-lullaby-abc.mp3',
  title: 'Happy Lullaby',
  artist: 'cynicmusic',
  duration: 39.6,
  ext: 'mp3' as const,
  credit: 'CC0 — opengameart.org',
};

function manifest(overrides: Record<string, unknown> = {}) {
  return {
    version: 1,
    catalog: 'music',
    order: ['happy-lullaby'],
    items: { 'happy-lullaby': track },
    ...overrides,
  };
}

describe('parseMusicManifest', () => {
  it('defaults the mode to a looping playlist', () => {
    expect(parseMusicManifest(manifest()).mode).toBe('loop');
  });

  it('accepts shuffle and single', () => {
    expect(parseMusicManifest(manifest({ mode: 'shuffle' })).mode).toBe('shuffle');
    expect(parseMusicManifest(manifest({ mode: 'single' })).mode).toBe('single');
  });

  it('accepts an empty playlist', () => {
    expect(parseMusicManifest(manifest({ order: [], items: {} })).order).toEqual([]);
  });

  it('rejects an unknown mode, a missing id and a non-audio ext', () => {
    expect(() => parseMusicManifest(manifest({ mode: 'radio' }))).toThrow();
    expect(() => parseMusicManifest(manifest({ order: ['nope'] }))).toThrow(/missing id/);
    expect(() =>
      parseMusicManifest(manifest({ items: { 'happy-lullaby': { ...track, ext: 'wav' } } }))
    ).toThrow();
  });
});

describe('music in the database layout', () => {
  it('lives at catalogs/music.manifest.json with bytes under music/', () => {
    expect(DB_DOCUMENT.catalog('music')).toBe('music.manifest.json');
    expect(MEDIA_PREFIXES).toContain('music/');
    expect(isSafeR2ObjectKey('music/happy-lullaby-abc.mp3')).toBe(true);
  });

  it('is indexed only once a manifest exists', () => {
    const base = {
      archive: { version: 1, catalog: 'archive', order: [], items: {} },
      branding: { version: 1, catalog: 'branding', category: 'branding', order: [], items: {} },
      trabalhos: { version: 1, catalog: 'trabalhos', category: 'trabalhos', order: [], items: {} },
      colagens: { version: 1, catalog: 'colagens', order: [], items: {} },
      cases: [],
    } as unknown as Parameters<typeof buildDatabaseIndex>[0];
    expect(buildDatabaseIndex(base).catalogs.music).toBeUndefined();
    expect(
      buildDatabaseIndex({ ...base, music: parseMusicManifest(manifest()) }).catalogs.music
    ).toMatchObject({ path: 'music.manifest.json', count: 1 });
  });
});
