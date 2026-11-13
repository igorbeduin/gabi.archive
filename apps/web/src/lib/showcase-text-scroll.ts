/**
 * Texto longo do case rolável com animação (#370). O `Observer` do Showcase escuta a janela inteira
 * com `preventDefault`, então a roda, o toque e o arrasto nunca rolavam a caixa `.showcase-text` de
 * um bloco maior que a tela: o gesto trocava de seção. Aqui, ouvindo antes dele (captura na janela),
 * o gesto que começa na seção de texto ativa e encontra a caixa ainda rolável naquela direção rola a
 * caixa, e o `Observer` ignora o evento (`ignoreCheck` com `consumes`). O gesto inteiro fica com a
 * caixa: quando o texto chega ao fim (ou ao início, subindo), só o gesto seguinte troca de seção.
 * Texto que cabe na tela nunca rola, e o primeiro gesto troca de seção, como antes.
 */

/** Pausa da roda (ms) que encerra um gesto: a inércia do trackpad chega em intervalos bem menores. */
export const WHEEL_GESTURE_GAP_MS = 250;

/** Folga (px) do fim da rolagem: com zoom, `scrollTop` pode parar numa fração antes do máximo. */
const SCROLL_EPSILON = 1;

/** Altura de uma "linha" da roda (`deltaMode` 1), como a do navegador para texto comum. */
const WHEEL_LINE_PX = 16;

/** A caixa ainda rola na direção do gesto? `delta` > 0 desce o texto; < 0 sobe. */
export function canScrollText(box: HTMLElement, delta: number): boolean {
  if (delta > 0) {
    return box.scrollTop < box.scrollHeight - box.clientHeight - SCROLL_EPSILON;
  }
  if (delta < 0) {
    return box.scrollTop > SCROLL_EPSILON;
  }
  return false;
}

/** Rola a caixa sem passar dos limites. */
function scrollTextBy(box: HTMLElement, delta: number) {
  const max = Math.max(0, box.scrollHeight - box.clientHeight);
  box.scrollTop = Math.min(max, Math.max(0, box.scrollTop + delta));
}

function wheelPixels(event: WheelEvent): number {
  if (event.deltaMode === 1) {
    return event.deltaY * WHEEL_LINE_PX;
  }
  if (event.deltaMode === 2) {
    return event.deltaY * window.innerHeight;
  }
  return event.deltaY;
}

/**
 * Dono de um gesto: `undefined` = ainda não decidido (nenhum movimento), `null` = a navegação entre
 * seções, um elemento = a caixa de texto que o gesto rola.
 */
type GestureOwner = HTMLElement | null | undefined;

export interface ShowcaseTextScroll {
  /** O evento rolou (ou pertence a um gesto que rola) a caixa de texto: o `Observer` o ignora. */
  consumes(event: Event): boolean;
  dispose(): void;
}

export interface ShowcaseTextScrollOptions {
  /** Relógio em ms (testes). */
  now?: () => number;
  /** Eventos do arrasto (testes); por padrão, os mesmos do `Observer` neste navegador. */
  dragEvents?: 'touch' | 'pointer';
}

/**
 * Liga a rolagem dos textos longos do Showcase em `root` (`.showcase-layout`). Só a seção ativa
 * conta, e o gesto precisa começar dentro dela (não nos controles flutuantes). Devolve `consumes`,
 * para o `ignoreCheck` do `Observer`, e `dispose`, para o cleanup do `astro:before-swap`.
 */
export function bindShowcaseTextScroll(
  root: HTMLElement,
  options: ShowcaseTextScrollOptions = {}
): ShowcaseTextScroll {
  const now = options.now ?? (() => performance.now());
  const consumed = new WeakSet<Event>();

  let wheelOwner: GestureOwner;
  let lastWheelAt = Number.NEGATIVE_INFINITY;
  let dragOwner: GestureOwner;
  let dragY = 0;
  let pressed = false;

  /** A caixa de texto da seção ativa, se o evento veio de dentro dessa seção. */
  function activeTextBox(target: EventTarget | null): HTMLElement | null {
    const section = root.querySelector('.showcase-section--active.showcase-section--text');
    if (!section || !(target instanceof Node) || !section.contains(target)) {
      return null;
    }
    return section.querySelector<HTMLElement>('.showcase-text');
  }

  /** Decide o dono do gesto no primeiro movimento e, se for a caixa, rola e consome o evento. */
  function step(event: Event, owner: GestureOwner, delta: number): GestureOwner {
    let next = owner;
    if (next === undefined && delta !== 0) {
      const box = activeTextBox(event.target);
      next = box && canScrollText(box, delta) ? box : null;
    }
    if (next) {
      scrollTextBy(next, delta);
      consumed.add(event);
      if (event.cancelable) {
        event.preventDefault();
      }
    }
    return next;
  }

  const onWheel = (event: WheelEvent) => {
    const time = now();
    if (time - lastWheelAt > WHEEL_GESTURE_GAP_MS) {
      wheelOwner = undefined;
    }
    lastWheelAt = time;
    wheelOwner = step(event, wheelOwner, wheelPixels(event));
  };

  /** Começo de um arrasto (toque ou ponteiro): o dono do gesto se decide no primeiro movimento. */
  const press = (y: number) => {
    pressed = true;
    dragOwner = undefined;
    dragY = y;
  };

  /** Arrastar para cima (y diminui) desce o texto, como a rolagem nativa. */
  const drag = (event: Event, y: number) => {
    if (!pressed) {
      return;
    }
    const delta = dragY - y;
    dragY = y;
    dragOwner = step(event, dragOwner, delta);
  };

  const release = () => {
    pressed = false;
  };

  // Os mesmos eventos que o `Observer` escuta (`Observer.eventTypes`): toque onde o navegador tem
  // eventos de toque; senão, ponteiro (mouse, caneta e o toque de quem não tem eventos de toque).
  const dragEvents =
    options.dragEvents ?? ('ontouchstart' in document.documentElement ? 'touch' : 'pointer');
  const dragListeners: Array<[string, EventListener]> =
    dragEvents === 'touch'
      ? [
          [
            'touchstart',
            ((event: TouchEvent) => press(event.touches[0]?.clientY ?? 0)) as EventListener,
          ],
          [
            'touchmove',
            ((event: TouchEvent) => {
              const touch = event.touches[0];
              if (touch) {
                drag(event, touch.clientY);
              }
            }) as EventListener,
          ],
          ['touchend', release],
          ['touchcancel', release],
        ]
      : [
          [
            'pointerdown',
            ((event: PointerEvent) => {
              if (event.button === 0) {
                press(event.clientY);
              }
            }) as EventListener,
          ],
          ['pointermove', ((event: PointerEvent) => drag(event, event.clientY)) as EventListener],
          ['pointerup', release],
          ['pointercancel', release],
        ];

  // Captura na janela, o primeiro ponto do caminho do evento: roda antes dos listeners do
  // `Observer` (na janela e no documento). `passive: false` para o `preventDefault` valer.
  const listeners: Array<[string, EventListener]> = [
    ['wheel', onWheel as EventListener],
    ...dragListeners,
  ];
  for (const [type, listener] of listeners) {
    window.addEventListener(type, listener, { capture: true, passive: false });
  }

  return {
    consumes: (event) => consumed.has(event),
    dispose: () => {
      for (const [type, listener] of listeners) {
        window.removeEventListener(type, listener, { capture: true });
      }
    },
  };
}
