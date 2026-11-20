import { describe, expect, it } from 'vitest';
import { DB_DOCUMENT, isSafeR2ObjectKey, MEDIA_PREFIXES } from '../src/db-paths';
import { buildDatabaseIndex } from '../src/ingest/build-index';
import { parseMusicManifest, parseMusicPlaylist } from '../src/schemas';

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

  // #465: quem grava e apaga (admin, save, scripts) só aceita a faixa em music/ com a extensão de ext.
  const withKey = (key: string, ext = 'mp3') =>
    manifest({ items: { 'happy-lullaby': { ...track, key, ext } } });

  it('rejects a key outside music/, with traversal, absolute or not ending in .ext (#465)', () => {
    for (const key of [
      'archive/happy-lullaby-abc.mp3',
      'videos/happy-lullaby-abc.mp3',
      'music/happy-lullaby-abc.ogg',
      'music/happy-lullaby-abc.wav',
      'music/happy-lullaby-abc',
      'music/happy-lullaby-abc.mp3.exe',
    ]) {
      expect(() => parseMusicManifest(withKey(key)), key).toThrow(/precisa estar em music\//);
    }
    for (const key of ['https://evil.example/music/a.mp3', 'music/../archive/a.mp3']) {
      expect(() => parseMusicManifest(withKey(key)), key).toThrow(/key de mídia inválida/);
    }
    expect(() => parseMusicManifest(withKey('music/happy-lullaby-abc.mp3', 'ogg'))).toThrow(
      /terminar em \.ogg/
    );
  });

  it('accepts the keys the admin writes, mp3 and ogg (#465)', () => {
    expect(
      parseMusicManifest(withKey('music/happy-lullaby-abc.mp3')).items['happy-lullaby'].key
    ).toBe('music/happy-lullaby-abc.mp3');
    expect(parseMusicManifest(withKey('music/happy-lullaby-abc.ogg', 'ogg')).order).toEqual([
      'happy-lullaby',
    ]);
  });
});

describe('parseMusicPlaylist (player do site)', () => {
  it('checks the manifest like parseMusicManifest but not the folder of the key (#465)', () => {
    const elsewhere = manifest({
      items: { 'happy-lullaby': { ...track, key: 'archive/happy-lullaby-abc.mp3' } },
    });
    expect(parseMusicPlaylist(elsewhere).items['happy-lullaby'].key).toBe(
      'archive/happy-lullaby-abc.mp3'
    );
    expect(() =>
      parseMusicPlaylist(
        manifest({ items: { 'happy-lullaby': { ...track, key: 'https://evil.example/a.mp3' } } })
      )
    ).toThrow(/key de mídia inválida/);
    expect(() => parseMusicPlaylist(manifest({ order: ['nope'] }))).toThrow(/missing id/);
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
