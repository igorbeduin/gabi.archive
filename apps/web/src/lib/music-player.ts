/**
 * Site-wide music player (#39).
 *
 * The playlist lives in R2 (`catalogs/music.manifest.json`, managed by the
 * admin) and is read at runtime, so the build never sees it: a track the admin
 * adds or removes plays (or stops) without a deploy. Mounted once from a
 * `transition:persist` component, so the audio survives route changes.
 */

// Subpaths em vez do barrel (#561). O `schemas` ainda traz o zod para a validação da playlist, mas
// só neste módulo, que chega por `import()` depois da primeira pintura (#550).
import { DB_DOCUMENT } from '@gabi/catalog/db-paths';
import { getManifestBaseUrl, resolveMediaUrl } from '@gabi/catalog/resolve-url';
import { type MusicManifest, type MusicTrack, parseMusicPlaylist } from '@gabi/catalog/schemas';
import { labelWithVisibleText } from './label-in-name';

export type MusicPlayerState = 'hidden' | 'waiting' | 'playing' | 'paused';

/** `paused` once the visitor pauses; autoplay stays off on later visits until they play again. */
export const MUSIC_PREF_KEY = 'gabi-music';

/** Track ids in play order. `shuffle` is a Fisher–Yates over the catalog order. */
export function playOrder(manifest: MusicManifest, random: () => number = Math.random): string[] {
  const ids = manifest.order.filter((id) => manifest.items[id]);
  if (manifest.mode === 'single') {
    return ids.slice(0, 1);
  }
  if (manifest.mode === 'shuffle') {
    const shuffled = ids.slice();
    for (let i = shuffled.length - 1; i > 0; i -= 1) {
      const j = Math.floor(random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    return shuffled;
  }
  return ids;
}

export function readMusicPref(storage: Pick<Storage, 'getItem'> | null): 'playing' | 'paused' {
  try {
    return storage?.getItem(MUSIC_PREF_KEY) === 'paused' ? 'paused' : 'playing';
  } catch {
    return 'playing';
  }
}

export function writeMusicPref(
  storage: Pick<Storage, 'setItem'> | null,
  value: 'playing' | 'paused'
): void {
  try {
    storage?.setItem(MUSIC_PREF_KEY, value);
  } catch {
    // private mode / blocked storage: preference just isn't remembered
  }
}

export function musicManifestUrl(): string {
  return `${getManifestBaseUrl()}/${DB_DOCUMENT.catalog('music')}`;
}

export async function fetchMusicManifest(
  fetcher: typeof fetch = fetch
): Promise<MusicManifest | null> {
  try {
    const res = await fetcher(musicManifestUrl(), { signal: AbortSignal.timeout(8000) });
    if (!res.ok) {
      return null;
    }
    return parseMusicPlaylist(await res.json());
  } catch {
    return null;
  }
}

function safeStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

const STATE_LABELS: Record<Exclude<MusicPlayerState, 'hidden'>, string> = {
  waiting: 'clique para tocar',
  playing: 'on',
  paused: 'off',
};

export function mountMusicPlayer(root: HTMLElement): void {
  if (root.dataset.musicBound === 'true') {
    return;
  }
  root.dataset.musicBound = 'true';

  const found = root.querySelector('[data-music-toggle]');
  const label = root.querySelector('[data-music-state-label]');
  const visibleText = root.querySelector('[data-music-text]');
  if (!(found instanceof HTMLButtonElement)) {
    return;
  }
  const button: HTMLButtonElement = found;

  const audio = new Audio();
  audio.preload = 'none';
  let queue: string[] = [];
  let index = 0;
  let manifest: MusicManifest | null = null;
  // O DOM começa no `data-state="pending"` do SSR (lugar reservado no canto, #581); aqui dentro
  // `hidden` também quer dizer "ainda sem decisão", até o `start()` chamar o `setState`.
  let state: MusicPlayerState = 'hidden';
  let failures = 0;
  /** Paused by a Showcase video with sound; resumes when that video stops. */
  let duckedBy: HTMLVideoElement | null = null;

  function setState(next: MusicPlayerState) {
    state = next;
    root.dataset.state = next;
    root.hidden = next === 'hidden';
    if (next === 'hidden') {
      return;
    }
    const playing = next === 'playing';
    button.setAttribute('aria-pressed', String(playing));
    // Rótulos no idioma da página vêm do SSR (`data-label-*`, #70).
    const { labelPlay, labelPause, labelWaiting, locale = 'pt' } = root.dataset;
    if (label) {
      label.textContent = next === 'waiting' && labelWaiting ? labelWaiting : STATE_LABELS[next];
    }
    // O nome começa pelo texto que se vê ("Música off, tocar música", #548). Esperando
    // o gesto, o texto visível ("música clique para tocar") já diz a ação e basta.
    let action = playing ? (labelPause ?? 'Pausar música') : (labelPlay ?? 'Tocar música');
    if (next === 'waiting') {
      action = '';
    }
    button.setAttribute(
      'aria-label',
      labelWithVisibleText(visibleText?.textContent ?? '', action, locale)
    );
  }

  function currentTrack(): MusicTrack | null {
    const id = queue[index];
    return (id && manifest?.items[id]) || null;
  }

  function load(track: MusicTrack) {
    audio.src = resolveMediaUrl(track.key);
    audio.loop = manifest?.mode === 'single';
    button.title = track.artist ? `${track.title} — ${track.artist}` : track.title;
  }

  async function play(): Promise<boolean> {
    try {
      await audio.play();
      failures = 0;
      setState('playing');
      return true;
    } catch (err) {
      if (err instanceof DOMException && err.name === 'NotAllowedError') {
        setState('waiting');
        armGesture();
      } else if (root.dataset.state === 'pending') {
        // Outra falha antes da 1ª decisão (`AbortError`, ou a de uma faixa que o `error` do áudio
        // já trata): a playlist existe, então o controle aparece pausado, para o visitante tentar
        // de novo, em vez de deixar o lugar reservado vazio para sempre (#581).
        setState('paused');
      }
      return false;
    }
  }

  function advance() {
    if (!manifest || queue.length === 0) {
      return;
    }
    index += 1;
    if (index >= queue.length) {
      index = 0;
      if (manifest.mode === 'shuffle') {
        queue = playOrder(manifest);
      }
    }
    const track = currentTrack();
    if (track) {
      load(track);
    }
  }

  // Browsers block sound before a user gesture; the first click or key press
  // anywhere starts it. `wheel` does not count as activation.
  function onGesture(event: Event) {
    if (event.target instanceof Node && button.contains(event.target)) {
      return; // the toggle's own click decides
    }
    disarmGesture();
    if (state === 'waiting') {
      void play();
    }
  }
  function armGesture() {
    document.addEventListener('pointerdown', onGesture, true);
    document.addEventListener('keydown', onGesture, true);
  }
  function disarmGesture() {
    document.removeEventListener('pointerdown', onGesture, true);
    document.removeEventListener('keydown', onGesture, true);
  }

  audio.addEventListener('ended', () => {
    advance();
    void play();
  });

  audio.addEventListener('error', () => {
    failures += 1;
    if (failures >= queue.length) {
      audio.removeAttribute('src');
      setState('hidden');
      return;
    }
    advance();
    // `hidden` aqui é a 1ª tentativa (DOM ainda em `pending`, #581): a próxima faixa tenta tocar.
    if (state === 'playing' || state === 'hidden') {
      void play();
    }
  });

  button.addEventListener('click', () => {
    if (state === 'playing') {
      audio.pause();
      duckedBy = null;
      writeMusicPref(safeStorage(), 'paused');
      setState('paused');
      return;
    }
    disarmGesture();
    writeMusicPref(safeStorage(), 'playing');
    void play();
  });

  // A Showcase video with sound takes over; the music comes back after it.
  document.addEventListener(
    'play',
    (event) => {
      const video = event.target;
      if (!(video instanceof HTMLVideoElement) || video.muted || state !== 'playing') {
        return;
      }
      duckedBy = video;
      audio.pause();
      setState('paused');
      const resume = () => {
        video.removeEventListener('pause', resume);
        video.removeEventListener('ended', resume);
        if (duckedBy === video) {
          duckedBy = null;
          void play();
        }
      };
      video.addEventListener('pause', resume);
      video.addEventListener('ended', resume);
    },
    true
  );

  async function start() {
    manifest = await fetchMusicManifest();
    if (!manifest) {
      setState('hidden');
      return;
    }
    queue = playOrder(manifest);
    index = 0;
    const track = currentTrack();
    if (!track) {
      setState('hidden');
      return;
    }
    load(track);
    if (readMusicPref(safeStorage()) === 'paused') {
      setState('paused');
      return;
    }
    await play();
  }

  // Até o `start()` decidir, o DOM fica no `data-state="pending"` do SSR: escondido, com o lugar
  // reservado na fileira do canto (#581). Um `setState('hidden')` aqui soltaria o lugar, e a
  // fileira andaria duas vezes.

  // Never compete with the first paint: start after load, when the main thread is idle.
  const begin = () => {
    const idle = (window as Window & { requestIdleCallback?: (cb: () => void) => void })
      .requestIdleCallback;
    if (idle) {
      idle(() => void start());
    } else {
      window.setTimeout(() => void start(), 200);
    }
  };
  if (document.readyState === 'complete') {
    begin();
  } else {
    window.addEventListener('load', begin, { once: true });
  }
}
