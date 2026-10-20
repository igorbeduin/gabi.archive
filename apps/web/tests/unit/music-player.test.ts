import { parseMusicManifest } from '@gabi/catalog';
import { describe, expect, it } from 'vitest';
import {
  fetchMusicManifest,
  MUSIC_PREF_KEY,
  musicManifestUrl,
  playOrder,
  readMusicPref,
  writeMusicPref,
} from '../../src/lib/music-player';

function track(id: string) {
  return { id, key: `music/${id}.mp3`, title: id, ext: 'mp3' as const };
}

function manifest(mode: 'loop' | 'shuffle' | 'single') {
  return parseMusicManifest({
    version: 1,
    catalog: 'music',
    mode,
    order: ['a', 'b', 'c'],
    items: { a: track('a'), b: track('b'), c: track('c') },
  });
}

describe('playOrder', () => {
  it('loop plays the catalog order', () => {
    expect(playOrder(manifest('loop'))).toEqual(['a', 'b', 'c']);
  });

  it('single plays only the first track', () => {
    expect(playOrder(manifest('single'))).toEqual(['a']);
  });

  it('shuffle is a permutation of the catalog', () => {
    const order = playOrder(manifest('shuffle'), () => 0);
    expect(order).toHaveLength(3);
    expect([...order].sort()).toEqual(['a', 'b', 'c']);
    expect(order).not.toEqual(['a', 'b', 'c']);
  });
});

describe('music preference', () => {
  it('defaults to playing and remembers a pause', () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
    };
    expect(readMusicPref(storage)).toBe('playing');
    writeMusicPref(storage, 'paused');
    expect(store.get(MUSIC_PREF_KEY)).toBe('paused');
    expect(readMusicPref(storage)).toBe('paused');
  });

  it('survives blocked storage', () => {
    const blocked = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    expect(readMusicPref(blocked)).toBe('playing');
    expect(() => writeMusicPref(blocked, 'paused')).not.toThrow();
  });
});

describe('fetchMusicManifest', () => {
  it('reads catalogs/music.manifest.json from R2', async () => {
    let requested = '';
    const fetcher = (async (url: string) => {
      requested = url;
      return new Response(JSON.stringify(manifest('loop')), { status: 200 });
    }) as unknown as typeof fetch;
    expect((await fetchMusicManifest(fetcher))?.order).toEqual(['a', 'b', 'c']);
    expect(requested).toBe(musicManifestUrl());
    expect(requested).toMatch(/\/catalogs\/music\.manifest\.json$/);
  });

  it('returns null when the manifest is missing, broken or R2 is down', async () => {
    const missing = (async () => new Response('', { status: 404 })) as unknown as typeof fetch;
    const broken = (async () =>
      new Response('{"nope":1}', { status: 200 })) as unknown as typeof fetch;
    const down = (async () => {
      throw new TypeError('network');
    }) as unknown as typeof fetch;
    expect(await fetchMusicManifest(missing)).toBeNull();
    expect(await fetchMusicManifest(broken)).toBeNull();
    expect(await fetchMusicManifest(down)).toBeNull();
  });
});
