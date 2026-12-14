import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  pauseArchiveVideos,
  syncArchiveVideo,
  watchArchiveVideos,
  withFirstFrame,
} from '../../src/lib/archive-video';

/**
 * #814 — vídeo do Acervo, na fila e no Lightbox: toca sozinho, mudo e em loop como no Showcase;
 * com `prefers-reduced-motion`, não toca e fica no 1º quadro, também quando a preferência muda com
 * a página aberta.
 */

/** O jsdom não implementa a reprodução: `play` e `pause` viram espiões. */
function video(): HTMLVideoElement & { play: ReturnType<typeof vi.fn> } {
  const el = document.createElement('video');
  el.dataset.archiveVideo = '';
  el.play = vi.fn(() => Promise.resolve());
  el.pause = vi.fn();
  return el as HTMLVideoElement & { play: ReturnType<typeof vi.fn> };
}

/** Um `MediaQueryList` de mentira, que a spec troca com `set`. */
function fakeMedia(matches: boolean) {
  const listeners = new Set<() => void>();
  const media = {
    matches,
    addEventListener: (_: string, fn: () => void) => listeners.add(fn),
    removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
    set(next: boolean) {
      media.matches = next;
      for (const fn of listeners) {
        fn();
      }
    },
    listeners,
  };
  return media;
}

afterEach(() => {
  document.body.replaceChildren();
});

describe('syncArchiveVideo (#814)', () => {
  it('sem movimento reduzido: mudo, autoplay e play()', () => {
    const el = video();
    syncArchiveVideo(el, false);
    expect(el.muted).toBe(true);
    expect(el.autoplay).toBe(true);
    expect(el.play).toHaveBeenCalledTimes(1);
  });

  it('com movimento reduzido: sem autoplay, pausado, no 1º quadro', () => {
    const el = video();
    el.autoplay = true;
    syncArchiveVideo(el, true);
    expect(el.autoplay).toBe(false);
    expect(el.play).not.toHaveBeenCalled();
    expect(el.pause).toHaveBeenCalled();
    expect(el.currentTime).toBe(0);
  });

  it('o play() recusado pelo navegador não vira erro na página', async () => {
    const el = video();
    el.play = vi.fn(() => Promise.reject(new DOMException('bloqueado', 'NotAllowedError')));
    expect(() => syncArchiveVideo(el, false)).not.toThrow();
    await Promise.resolve();
  });
});

describe('watchArchiveVideos (#814)', () => {
  it('liga os vídeos da raiz, acompanha a troca da preferência e solta o listener', () => {
    const root = document.createElement('div');
    const a = video();
    const b = video();
    const other = document.createElement('video');
    other.play = vi.fn(() => Promise.resolve());
    root.append(a, b, other);
    const media = fakeMedia(false);

    const stop = watchArchiveVideos(root, media as unknown as MediaQueryList);
    expect(a.play).toHaveBeenCalledTimes(1);
    expect(b.play).toHaveBeenCalledTimes(1);
    // Só os vídeos do Acervo: um `<video>` sem o atributo não é deste módulo.
    expect(other.play).not.toHaveBeenCalled();

    media.set(true);
    expect(a.autoplay).toBe(false);
    expect(a.pause).toHaveBeenCalled();

    stop();
    expect(media.listeners.size).toBe(0);
  });

  it('só toca o vídeo que está na tela; o que sai dela pausa', () => {
    const observers: FakeObserver[] = [];
    class FakeObserver {
      observed: Element[] = [];
      disconnected = false;
      constructor(readonly callback: (entries: Partial<IntersectionObserverEntry>[]) => void) {
        observers.push(this);
      }
      observe(el: Element) {
        this.observed.push(el);
      }
      disconnect() {
        this.disconnected = true;
      }
      report(target: Element, isIntersecting: boolean) {
        this.callback([{ target, isIntersecting }]);
      }
    }
    vi.stubGlobal('IntersectionObserver', FakeObserver);
    try {
      const root = document.createElement('div');
      const onScreen = video();
      const offScreen = video();
      root.append(onScreen, offScreen);
      const stop = watchArchiveVideos(root, fakeMedia(false) as unknown as MediaQueryList);
      // Antes de o observador responder, nenhum toca.
      expect(onScreen.play).not.toHaveBeenCalled();
      expect(offScreen.play).not.toHaveBeenCalled();

      const [observer] = observers;
      expect(observer.observed).toEqual([onScreen, offScreen]);
      observer.report(onScreen, true);
      expect(onScreen.play).toHaveBeenCalledTimes(1);
      expect(offScreen.play).not.toHaveBeenCalled();

      observer.report(onScreen, false);
      expect(onScreen.pause).toHaveBeenCalled();

      stop();
      expect(observer.disconnected).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('withFirstFrame põe o fragmento do 1º quadro na URL', () => {
    expect(withFirstFrame('https://media.example/archive/x.mp4')).toBe(
      'https://media.example/archive/x.mp4#t=0.001'
    );
  });

  it('pauseArchiveVideos para todos os vídeos do Acervo da raiz', () => {
    const root = document.createElement('div');
    const a = video();
    root.append(a);
    pauseArchiveVideos(root);
    expect(a.pause).toHaveBeenCalled();
  });
});
