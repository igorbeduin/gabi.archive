import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  bindGifAutoplay,
  GIF_AUTOPLAY_FALLBACK_DELAY_MS,
} from '../../src/components/ui/GifPlayback/gif-autoplay';

/** `matchMedia` controlável, que o jsdom não tem. */
function mockReducedMotion(initial: boolean) {
  const listeners = new Set<() => void>();
  const query = {
    matches: initial,
    addEventListener: (_type: string, fn: () => void) => listeners.add(fn),
    removeEventListener: (_type: string, fn: () => void) => listeners.delete(fn),
  };
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => query)
  );
  return {
    listeners,
    set(matches: boolean) {
      query.matches = matches;
      for (const fn of listeners) {
        fn();
      }
    },
  };
}

function setVisibility(state: 'visible' | 'hidden') {
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: state });
  document.dispatchEvent(new Event('visibilitychange'));
}

describe('bindGifAutoplay (#845)', () => {
  let playback: HTMLElement;

  beforeEach(() => {
    vi.useFakeTimers();
    // Sem `requestIdleCallback` (como o Safari): vale o atraso fixo.
    vi.stubGlobal('requestIdleCallback', undefined);
    Object.defineProperty(document, 'readyState', { configurable: true, value: 'complete' });
    setVisibility('visible');
    playback = document.createElement('div');
    playback.dataset.gifPlayback = '';
    playback.dataset.gifPlaying = 'false';
    document.body.append(playback);
  });

  afterEach(() => {
    playback.remove();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('começa a tocar sozinho depois do load, sem scroll, e continua tocando', () => {
    mockReducedMotion(false);
    const dispose = bindGifAutoplay(playback);

    // O início fica para depois de um momento ocioso: nada no caminho crítico (#550).
    expect(playback.dataset.gifPlaying).toBe('false');
    vi.advanceTimersByTime(GIF_AUTOPLAY_FALLBACK_DELAY_MS);
    expect(playback.dataset.gifPlaying).toBe('true');

    vi.advanceTimersByTime(60_000);
    expect(playback.dataset.gifPlaying).toBe('true');
    dispose();
  });

  it('espera o load quando a página ainda carrega', () => {
    mockReducedMotion(false);
    Object.defineProperty(document, 'readyState', { configurable: true, value: 'loading' });
    const dispose = bindGifAutoplay(playback);

    vi.advanceTimersByTime(5000);
    expect(playback.dataset.gifPlaying).toBe('false');

    window.dispatchEvent(new Event('load'));
    vi.advanceTimersByTime(GIF_AUTOPLAY_FALLBACK_DELAY_MS);
    expect(playback.dataset.gifPlaying).toBe('true');
    dispose();
  });

  it('fica no poster com prefers-reduced-motion e segue a troca da preferência', () => {
    const motion = mockReducedMotion(true);
    const dispose = bindGifAutoplay(playback);
    vi.advanceTimersByTime(5000);
    expect(playback.dataset.gifPlaying).toBe('false');

    motion.set(false);
    expect(playback.dataset.gifPlaying).toBe('true');
    motion.set(true);
    expect(playback.dataset.gifPlaying).toBe('false');
    dispose();
  });

  it('pausa com a aba oculta e volta ao voltar a aba', () => {
    mockReducedMotion(false);
    const dispose = bindGifAutoplay(playback);
    vi.advanceTimersByTime(GIF_AUTOPLAY_FALLBACK_DELAY_MS);
    expect(playback.dataset.gifPlaying).toBe('true');

    setVisibility('hidden');
    expect(playback.dataset.gifPlaying).toBe('false');
    setVisibility('visible');
    expect(playback.dataset.gifPlaying).toBe('true');
    dispose();
  });

  it('a limpeza cancela o início agendado e tira os listeners', () => {
    const motion = mockReducedMotion(false);
    const dispose = bindGifAutoplay(playback);
    dispose();

    vi.advanceTimersByTime(5000);
    expect(playback.dataset.gifPlaying).toBe('false');
    expect(motion.listeners.size).toBe(0);
    setVisibility('visible');
    expect(playback.dataset.gifPlaying).toBe('false');
  });

  it('depois da limpeza, esconder a aba não mexe mais no estado', () => {
    mockReducedMotion(false);
    const dispose = bindGifAutoplay(playback);
    vi.advanceTimersByTime(GIF_AUTOPLAY_FALLBACK_DELAY_MS);
    expect(playback.dataset.gifPlaying).toBe('true');

    dispose();
    setVisibility('hidden');
    expect(playback.dataset.gifPlaying).toBe('true');
  });
});
