import { parseMusicManifest } from '@gabi/catalog';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  fetchMusicManifest,
  MUSIC_PREF_KEY,
  mountMusicPlayer,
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

/**
 * Primeira faixa quebrada (#793): o `catch` do `play()` e o listener `error` do áudio podem rodar em
 * qualquer ordem. Nas duas, o player pula para a faixa seguinte e toca, sem passar por `paused`.
 */
describe('mountMusicPlayer com a 1ª faixa quebrada', () => {
  interface PlayCall {
    src: string;
    resolve: () => void;
    reject: (err: unknown) => void;
  }

  class FakeAudio extends EventTarget {
    static last: FakeAudio;
    src = '';
    loop = false;
    preload = '';
    calls: PlayCall[] = [];
    constructor() {
      super();
      FakeAudio.last = this;
    }
    play(): Promise<void> {
      return new Promise((resolve, reject) => {
        this.calls.push({ src: this.src, resolve, reject });
      });
    }
    pause() {}
    removeAttribute(name: string) {
      if (name === 'src') {
        this.src = '';
      }
    }
  }

  const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

  afterEach(() => {
    vi.unstubAllGlobals();
    document.body.innerHTML = '';
  });

  /** Monta o player e devolve o áudio dele, já com o `play()` da 1ª faixa pendente (ou pausado, com `paused`). */
  async function mount({ paused = false } = {}) {
    const playlist = manifest('loop');
    vi.stubGlobal('Audio', FakeAudio);
    vi.stubGlobal('requestIdleCallback', (cb: () => void) => cb());
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: true, json: async () => JSON.parse(JSON.stringify(playlist)) }))
    );
    window.localStorage.removeItem(MUSIC_PREF_KEY);
    if (paused) {
      window.localStorage.setItem(MUSIC_PREF_KEY, 'paused');
    }
    const root = document.createElement('div');
    root.dataset.state = 'pending';
    root.innerHTML = '<button type="button" data-music-toggle>Música</button>';
    document.body.append(root);
    const states: string[] = [];
    new MutationObserver(() => states.push(root.dataset.state ?? '')).observe(root, {
      attributes: true,
      attributeFilter: ['data-state'],
    });
    // O jsdom já está em `complete`: o player começa no `requestIdleCallback`, sem esperar o `load`.
    expect(document.readyState).toBe('complete');
    mountMusicPlayer(root);
    if (paused) {
      await vi.waitFor(() => expect(root.dataset.state).toBe('paused'));
      return { root, audio: FakeAudio.last, states };
    }
    await vi.waitFor(() => expect(FakeAudio.last.calls).toHaveLength(1));
    const audio = FakeAudio.last;
    expect(audio.calls[0].src).toMatch(/music\/a\.mp3$/);
    return { root, audio, states };
  }

  it('rejeição do play() antes do error: toca a faixa 2', async () => {
    const { root, audio, states } = await mount();
    audio.calls[0].reject(new DOMException('fonte', 'NotSupportedError'));
    await flush();
    audio.dispatchEvent(new Event('error'));
    await vi.waitFor(() => expect(audio.calls).toHaveLength(2));
    expect(audio.calls[1].src).toMatch(/music\/b\.mp3$/);
    audio.calls[1].resolve();
    await flush();
    expect(root.dataset.state).toBe('playing');
    expect(states).not.toContain('paused');
  });

  it('error antes da rejeição (Chrome): toca a faixa 2 sem passar por paused', async () => {
    const { root, audio, states } = await mount();
    audio.dispatchEvent(new Event('error'));
    expect(audio.calls).toHaveLength(2);
    expect(audio.calls[1].src).toMatch(/music\/b\.mp3$/);
    audio.calls[0].reject(new DOMException('trocada', 'AbortError'));
    await flush();
    audio.calls[1].resolve();
    await flush();
    expect(root.dataset.state).toBe('playing');
    expect(states).not.toContain('paused');
  });

  /** Autoplay bloqueado (#880): o 1º `play()` dá `NotAllowedError`, e o gesto do visitante tenta de novo. */
  async function blockedThenGesture() {
    const mounted = await mount();
    const { root, audio } = mounted;
    audio.calls[0].reject(new DOMException('sem gesto', 'NotAllowedError'));
    await flush();
    expect(root.dataset.state).toBe('waiting');
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(audio.calls).toHaveLength(2);
    expect(audio.calls[1].src).toMatch(/music\/a\.mp3$/);
    return mounted;
  }

  it('autoplay bloqueado, rejeição antes do error: o gesto toca a faixa 2 (#880)', async () => {
    const { root, audio } = await blockedThenGesture();
    audio.calls[1].reject(new DOMException('fonte', 'NotSupportedError'));
    await flush();
    audio.dispatchEvent(new Event('error'));
    await vi.waitFor(() => expect(audio.calls).toHaveLength(3));
    expect(audio.calls[2].src).toMatch(/music\/b\.mp3$/);
    audio.calls[2].resolve();
    await flush();
    expect(root.dataset.state).toBe('playing');
  });

  it('autoplay bloqueado, error antes da rejeição: o gesto toca a faixa 2 (#880)', async () => {
    const { root, audio } = await blockedThenGesture();
    audio.dispatchEvent(new Event('error'));
    expect(audio.calls).toHaveLength(3);
    expect(audio.calls[2].src).toMatch(/music\/b\.mp3$/);
    audio.calls[1].reject(new DOMException('trocada', 'AbortError'));
    await flush();
    audio.calls[2].resolve();
    await flush();
    expect(root.dataset.state).toBe('playing');
  });

  it('pausado, o clique no botão com a faixa quebrada toca a faixa 2 (#880)', async () => {
    const { root, audio } = await mount({ paused: true });
    root.querySelector('button')?.click();
    expect(audio.calls).toHaveLength(1);
    audio.calls[0].reject(new DOMException('fonte', 'NotSupportedError'));
    await flush();
    audio.dispatchEvent(new Event('error'));
    await vi.waitFor(() => expect(audio.calls).toHaveLength(2));
    expect(audio.calls[1].src).toMatch(/music\/b\.mp3$/);
    audio.calls[1].resolve();
    await flush();
    expect(root.dataset.state).toBe('playing');
  });

  it('sem gesto, um error depois do NotAllowedError não tenta tocar a faixa seguinte', async () => {
    const { root, audio } = await mount();
    audio.calls[0].reject(new DOMException('sem gesto', 'NotAllowedError'));
    await flush();
    audio.dispatchEvent(new Event('error'));
    await flush();
    expect(audio.calls).toHaveLength(1);
    expect(root.dataset.state).toBe('waiting');
  });

  it('AbortError da mesma faixa antes da 1ª decisão continua mostrando o controle pausado', async () => {
    const { root, audio } = await mount();
    audio.calls[0].reject(new DOMException('abortado', 'AbortError'));
    await flush();
    expect(root.dataset.state).toBe('paused');
  });
});
