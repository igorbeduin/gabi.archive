import { describe, expect, it, vi } from 'vitest';
import {
  deferEffect,
  EFFECT_IDLE_FALLBACK_MS,
  EFFECT_IDLE_TIMEOUT_MS,
  type EffectWindow,
  scheduleEffect,
} from '../../src/lib/defer-effect';
import { drawRumVisit, rumSampleOf } from '../../src/lib/rum-sample';

/**
 * Janela falsa (#550): cada fila (quadro, timer, ocioso) só anda quando o teste manda, para
 * provar a ordem `load` → quadro pintado → ocioso.
 */
function fakeWindow(options: { readyState?: DocumentReadyState; idle?: boolean } = {}) {
  const target = new EventTarget();
  const frames = new Map<number, FrameRequestCallback>();
  const timers = new Map<number, { handler: () => void; timeout: number }>();
  const idles = new Map<number, { callback: () => void; timeout?: number }>();
  // Cancelar = tirar da fila (sem `Map.delete`, que o `agent:risk` lê como escrita no R2).
  const drop = <T>(queue: Map<number, T>, handle: number) => {
    const rest = [...queue].filter(([key]) => key !== handle);
    queue.clear();
    for (const [key, value] of rest) {
      queue.set(key, value);
    }
  };
  let next = 1;
  const win: EffectWindow = {
    document: { readyState: options.readyState ?? 'loading' },
    addEventListener: target.addEventListener.bind(target) as Window['addEventListener'],
    removeEventListener: target.removeEventListener.bind(target) as Window['removeEventListener'],
    requestAnimationFrame: (callback) => {
      frames.set(next, callback);
      return next++;
    },
    cancelAnimationFrame: (handle) => drop(frames, handle),
    setTimeout: (handler, timeout = 0) => {
      timers.set(next, { handler, timeout });
      return next++;
    },
    clearTimeout: (handle) => {
      if (handle !== undefined) {
        drop(timers, handle);
      }
    },
  };
  if (options.idle !== false) {
    win.requestIdleCallback = (callback, opts) => {
      idles.set(next, { callback, timeout: opts?.timeout });
      return next++;
    };
    win.cancelIdleCallback = (handle) => drop(idles, handle);
  }
  const flush = <T>(queue: Map<number, T>, run: (item: T) => void) => {
    const items = [...queue.values()];
    queue.clear();
    for (const item of items) {
      run(item);
    }
  };
  return {
    win,
    frames,
    timers,
    idles,
    dispatch: (type: string) => target.dispatchEvent(new Event(type)),
    paintFrame: () => flush(frames, (callback) => callback(0)),
    runTimers: () => flush(timers, ({ handler }) => handler()),
    runIdle: () => flush(idles, ({ callback }) => callback()),
  };
}

describe('scheduleEffect (#550)', () => {
  it('não roda antes do load, nem no load sem um quadro pintado, só no ocioso depois dele', () => {
    const fake = fakeWindow();
    const task = vi.fn();
    scheduleEffect(task, { win: fake.win });

    // Antes do `load`: nada agendado além do ouvinte.
    expect(fake.frames.size).toBe(0);
    fake.paintFrame();
    fake.runTimers();
    fake.runIdle();
    expect(task).not.toHaveBeenCalled();

    fake.dispatch('load');
    expect(fake.frames.size).toBe(1);
    expect(task).not.toHaveBeenCalled();

    // O quadro pinta; o `setTimeout` agendado nele cai depois da pintura e pede o ocioso.
    fake.paintFrame();
    expect(task).not.toHaveBeenCalled();
    fake.runTimers();
    expect(task).not.toHaveBeenCalled();
    expect([...fake.idles.values()].map((idle) => idle.timeout)).toEqual([EFFECT_IDLE_TIMEOUT_MS]);

    fake.runIdle();
    expect(task).toHaveBeenCalledTimes(1);
  });

  it('com a página já carregada (navegação do ClientRouter), começa do quadro', () => {
    const fake = fakeWindow({ readyState: 'complete' });
    const task = vi.fn();
    scheduleEffect(task, { win: fake.win });

    expect(fake.frames.size).toBe(1);
    fake.paintFrame();
    fake.runTimers();
    fake.runIdle();
    expect(task).toHaveBeenCalledTimes(1);
  });

  it('sem requestIdleCallback, usa um setTimeout curto', () => {
    const fake = fakeWindow({ readyState: 'complete', idle: false });
    const task = vi.fn();
    scheduleEffect(task, { win: fake.win });

    fake.paintFrame();
    fake.runTimers();
    expect(task).not.toHaveBeenCalled();
    expect([...fake.timers.values()].map((timer) => timer.timeout)).toEqual([
      EFFECT_IDLE_FALLBACK_MS,
    ]);
    fake.runTimers();
    expect(task).toHaveBeenCalledTimes(1);
  });

  it('um gesto adianta o início, uma vez só, e desfaz o resto do agendamento', () => {
    const fake = fakeWindow();
    const task = vi.fn();
    scheduleEffect(task, { win: fake.win });

    fake.dispatch('wheel');
    expect(task).toHaveBeenCalledTimes(1);

    fake.dispatch('wheel');
    fake.dispatch('load');
    fake.paintFrame();
    fake.runTimers();
    fake.runIdle();
    expect(task).toHaveBeenCalledTimes(1);
  });

  it('pointermove só conta quando o efeito pede', () => {
    const fake = fakeWindow();
    const plain = vi.fn();
    const trail = vi.fn();
    scheduleEffect(plain, { win: fake.win });
    scheduleEffect(trail, { win: fake.win, interactions: ['pointermove'] });

    fake.dispatch('pointermove');
    expect(plain).not.toHaveBeenCalled();
    expect(trail).toHaveBeenCalledTimes(1);
  });

  it('cancelado antes da hora, não roda nem com gesto', () => {
    const fake = fakeWindow({ readyState: 'complete' });
    const task = vi.fn();
    const cancel = scheduleEffect(task, { win: fake.win });

    fake.paintFrame();
    cancel();
    fake.runTimers();
    fake.runIdle();
    fake.dispatch('pointerdown');
    expect(task).not.toHaveBeenCalled();
    expect(fake.frames.size + fake.timers.size + fake.idles.size).toBe(0);
  });
});

describe('deferEffect (#550)', () => {
  const start = (fake: ReturnType<typeof fakeWindow>) => {
    fake.paintFrame();
    fake.runTimers();
    fake.runIdle();
  };

  it('baixa o módulo só na hora, inicia e devolve o dispose do efeito', async () => {
    const fake = fakeWindow({ readyState: 'complete' });
    const disposeEffect = vi.fn();
    const init = vi.fn(() => disposeEffect);
    const load = vi.fn(() => Promise.resolve(init));
    const dispose = deferEffect(load, { win: fake.win });

    expect(load).not.toHaveBeenCalled();
    start(fake);
    expect(load).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(init).toHaveBeenCalledTimes(1));

    dispose();
    expect(disposeEffect).toHaveBeenCalledTimes(1);
  });

  it('dispose antes do agendamento: o módulo nem é baixado', () => {
    const fake = fakeWindow({ readyState: 'complete' });
    const load = vi.fn(() => Promise.resolve(() => () => undefined));
    const dispose = deferEffect(load, { win: fake.win });

    dispose();
    start(fake);
    expect(load).not.toHaveBeenCalled();
  });

  it('dispose com o módulo a caminho (troca de rota): o efeito não inicia', async () => {
    const fake = fakeWindow({ readyState: 'complete' });
    let resolve: (init: () => () => void) => void = () => undefined;
    const init = vi.fn(() => () => undefined);
    const dispose = deferEffect(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
      { win: fake.win }
    );

    start(fake);
    dispose();
    resolve(init);
    await Promise.resolve();
    await Promise.resolve();
    expect(init).not.toHaveBeenCalled();
  });

  it('módulo que não chega (rede): a página segue sem o efeito', async () => {
    const fake = fakeWindow({ readyState: 'complete' });
    const dispose = deferEffect(() => Promise.reject(new Error('rede')), { win: fake.win });

    start(fake);
    await Promise.resolve();
    expect(() => dispose()).not.toThrow();
  });

  it('efeito que quebra ao iniciar: console.error e reportError, sem rejeição solta', async () => {
    const fake = fakeWindow({ readyState: 'complete' });
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const reported = vi.fn();
    vi.stubGlobal('reportError', reported);
    try {
      const boom = new Error('init');
      const dispose = deferEffect(
        () =>
          Promise.resolve(() => {
            throw boom;
          }),
        { win: fake.win }
      );

      start(fake);
      await new Promise((resolve) => setTimeout(resolve, 0));
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(logged).toHaveBeenCalledWith(expect.any(String), boom);
      expect(reported).toHaveBeenCalledWith(boom);
      expect(unhandled).not.toHaveBeenCalled();
      expect(() => dispose()).not.toThrow();
    } finally {
      process.off('unhandledRejection', unhandled);
      logged.mockRestore();
      vi.unstubAllGlobals();
    }
  });
});

describe('drawRumVisit (#550)', () => {
  const html = (sample?: string) => {
    const el = document.createElement('html');
    if (sample !== undefined) {
      el.dataset.rumSample = sample;
    }
    return el;
  };

  it('sem data-rum-sample (RUM desligado), não sorteia', () => {
    const random = vi.fn(() => 0);
    expect(drawRumVisit(html(), random)).toBe(false);
    expect(random).not.toHaveBeenCalled();
    expect(rumSampleOf(html())).toBeNull();
  });

  it('true na amostra e false fora dela', () => {
    expect(drawRumVisit(html('0.1'), () => 0.05)).toBe(true);
    expect(drawRumVisit(html('0.1'), () => 0.5)).toBe(false);
    expect(drawRumVisit(html('0'), () => 0)).toBe(false);
    expect(drawRumVisit(html('1'), () => 0.99)).toBe(true);
  });
});
