/**
 * Início dos efeitos depois da primeira pintura (#550).
 *
 * Efeito que não muda o que aparece na primeira dobra (trilha de pixels, tilt e giro no scroll,
 * chaveiro, música) não entra no caminho crítico: o script do componente só agenda, e o módulo do
 * efeito (com o GSAP) é baixado e iniciado depois que a página pintou. O estado de antes do efeito
 * é o do CSS (peças paradas, trilha vazia, player escondido com o lugar reservado na fileira do
 * canto, #581), então nada pula quando ele começa. A exceção é a página sem playlist: o player
 * nunca aparece, e o lugar reservado se fecha quando a resposta do R2 diz que não há faixas.
 *
 * Ordem: o `load` da janela (já passado numa navegação do `ClientRouter`), um quadro pintado
 * (`requestAnimationFrame` e um `setTimeout` depois dele) e um `requestIdleCallback` com teto de
 * `EFFECT_IDLE_TIMEOUT_MS`; sem ele, um `setTimeout` de `EFFECT_IDLE_FALLBACK_MS`. Um gesto do
 * visitante (`interactions`) adianta o início: quem gira a roda antes do ocioso já vê o efeito.
 */

/** Teto do `requestIdleCallback`, o mesmo da flor (#386). */
export const EFFECT_IDLE_TIMEOUT_MS = 2000;
/** Espera sem `requestIdleCallback` (Safari), a mesma do `MusicPlayer`. */
export const EFFECT_IDLE_FALLBACK_MS = 200;
/** Gestos que adiantam o início. `pointermove` fica de fora: o mouse parado no load não conta. */
export const EFFECT_INTERACTION_EVENTS = ['pointerdown', 'keydown', 'touchstart', 'wheel'] as const;

/** O pedaço da `window` que o agendamento usa (os testes passam um falso). */
export interface EffectWindow {
  document: { readyState: DocumentReadyState };
  addEventListener: Window['addEventListener'];
  removeEventListener: Window['removeEventListener'];
  requestAnimationFrame: (callback: FrameRequestCallback) => number;
  cancelAnimationFrame: (handle: number) => void;
  setTimeout: (handler: () => void, timeout?: number) => number;
  clearTimeout: (handle: number | undefined) => void;
  requestIdleCallback?: (callback: () => void, options?: { timeout: number }) => number;
  cancelIdleCallback?: (handle: number) => void;
}

export interface ScheduleEffectOptions {
  /** Eventos (na `window`, em captura) que adiantam o início. */
  interactions?: readonly string[];
  win?: EffectWindow;
}

const LISTENER_OPTIONS = { capture: true, passive: true } as const;

/**
 * Roda `task` uma vez, depois da primeira pintura e com a main thread folgada, ou no primeiro
 * gesto de `interactions`. Devolve o cancelamento (sem efeito depois que `task` rodou).
 */
export function scheduleEffect(task: () => void, options: ScheduleEffectOptions = {}): () => void {
  const win = options.win ?? (window as unknown as EffectWindow);
  const interactions = options.interactions ?? EFFECT_INTERACTION_EVENTS;
  let settled = false;
  let frame: number | undefined;
  let timer: number | undefined;
  let idle: number | undefined;

  const stop = () => {
    settled = true;
    win.removeEventListener('load', afterLoad);
    for (const type of interactions) {
      win.removeEventListener(type, run, LISTENER_OPTIONS);
    }
    if (frame !== undefined) {
      win.cancelAnimationFrame(frame);
    }
    if (timer !== undefined) {
      win.clearTimeout(timer);
    }
    if (idle !== undefined) {
      win.cancelIdleCallback?.(idle);
    }
  };

  function run() {
    if (settled) {
      return;
    }
    stop();
    task();
  }

  function whenIdle() {
    timer = undefined;
    if (typeof win.requestIdleCallback === 'function') {
      idle = win.requestIdleCallback(run, { timeout: EFFECT_IDLE_TIMEOUT_MS });
    } else {
      timer = win.setTimeout(run, EFFECT_IDLE_FALLBACK_MS);
    }
  }

  function afterLoad() {
    // O rAF roda antes da pintura do quadro; o `setTimeout` agendado nele, depois dela.
    frame = win.requestAnimationFrame(() => {
      frame = undefined;
      timer = win.setTimeout(whenIdle, 0);
    });
  }

  for (const type of interactions) {
    win.addEventListener(type, run, LISTENER_OPTIONS);
  }
  if (win.document.readyState === 'complete') {
    afterLoad();
  } else {
    win.addEventListener('load', afterLoad, { once: true });
  }

  return () => {
    if (!settled) {
      stop();
    }
  };
}

/**
 * Efeito de página com `dispose` (padrão do `astro:before-swap`, ADR 002): agenda com
 * `scheduleEffect`, baixa o módulo com `load` (que resolve a função de início) e só inicia se
 * ninguém cancelou nesse meio-tempo. O `dispose` devolvido cancela o agendamento, ignora um módulo
 * que chegue depois e desfaz o efeito já iniciado. Sem o módulo (rede), a página segue sem ele; um
 * erro ao iniciar vai para o `console.error`.
 */
export function deferEffect(
  load: () => Promise<() => () => void>,
  options: ScheduleEffectOptions = {}
): () => void {
  let disposed = false;
  let disposeStarted: (() => void) | undefined;
  const cancel = scheduleEffect(() => {
    load().then(
      (start) => {
        if (disposed) {
          return;
        }
        try {
          disposeStarted = start();
        } catch (error) {
          // Um efeito que quebra ao iniciar não derruba a página nem vira rejeição solta.
          console.error('[defer-effect] efeito não iniciou', error);
          // Como erro da janela: o `watchErrors` do RUM continua contando a falha.
          reportError(error);
        }
      },
      () => undefined
    );
  }, options);

  return () => {
    disposed = true;
    cancel();
    disposeStarted?.();
    disposeStarted = undefined;
  };
}
