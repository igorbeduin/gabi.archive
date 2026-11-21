/**
 * Texto longo do case rolável com animação (#370). O `Observer` do Showcase escuta a janela inteira
 * com `preventDefault`, então a roda, o toque e o arrasto nunca rolavam a caixa `.showcase-text` de
 * um bloco maior que a tela: o gesto trocava de seção. Aqui, ouvindo antes dele (captura na janela),
 * o gesto que começa na seção de texto ativa e encontra a caixa ainda rolável naquela direção rola a
 * caixa, e o `Observer` ignora o evento (`ignoreCheck` com `consumes`). O gesto inteiro fica com a
 * caixa: quando o texto chega ao fim (ou ao início, subindo), só o gesto seguinte troca de seção.
 * Texto que cabe na tela nunca rola, e o primeiro gesto troca de seção, como antes.
 *
 * Refinamentos da #477: o dono do gesto só se decide depois de `GESTURE_DEAD_ZONE_PX` de movimento
 * (um tremor de 1 px na direção contrária não entrega o gesto ao `Observer`); a roda e o toque sobre
 * a caixa ficam com o próprio navegador (rolagem suave da roda, inércia do toque, sem
 * `preventDefault`), e só o arrasto do mouse e o gesto fora da caixa (nas margens da seção) rolam à
 * mão; o `pointermove` sem o botão principal apertado não rola (ponteiro solto fora da janela).
 */

import { wheelDeltaPixels } from './wheel-gesture';

/** Pausa da roda (ms) que encerra um gesto: a inércia do trackpad chega em intervalos bem menores. */
export const WHEEL_GESTURE_GAP_MS = 250;

/**
 * Movimento (px) somado antes de decidir o dono do gesto (#477). O mesmo `dragMinimum` do `Observer`
 * do Showcase: nenhum dos dois reage antes disso.
 */
export const GESTURE_DEAD_ZONE_PX = 8;

/** Folga (px) do fim da rolagem: com zoom, `scrollTop` pode parar numa fração antes do máximo. */
const SCROLL_EPSILON = 1;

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
  return wheelDeltaPixels(event.deltaY, event.deltaMode, window.innerHeight);
}

/**
 * Um gesto: `owner` `undefined` = ainda não decidido, `null` = a navegação entre seções, um elemento
 * = a caixa de texto que o gesto rola. `pending` soma o movimento enquanto o dono não se decide.
 * `reach` guarda, do primeiro evento sobre a caixa, para onde ela ainda rolava: na zona morta o
 * navegador já pode tê-la rolado até o fim, e o gesto que começou com ela rolável fica com ela.
 */
interface Gesture {
  owner: HTMLElement | null | undefined;
  pending: number;
  reach?: { up: boolean; down: boolean };
}

const newGesture = (): Gesture => ({ owner: undefined, pending: 0 });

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

  let wheel = newGesture();
  let lastWheelAt = Number.NEGATIVE_INFINITY;
  let drag = newGesture();
  let dragY = 0;
  let pressed = false;

  /** A caixa de texto da seção ativa, se o evento veio de dentro dessa seção e ela transborda. */
  function scrollableTextBox(target: EventTarget | null): HTMLElement | null {
    const section = root.querySelector('.showcase-section--active.showcase-section--text');
    if (!section || !(target instanceof Node) || !section.contains(target)) {
      return null;
    }
    const box = section.querySelector<HTMLElement>('.showcase-text');
    return box && (canScrollText(box, 1) || canScrollText(box, -1)) ? box : null;
  }

  /**
   * O navegador rola a caixa sozinho neste evento? Roda e toque com o alvo dentro dela, sim (com a
   * inércia e a rolagem suave dele); e também o evento que não dá mais para cancelar, porque aí a
   * rolagem nativa já começou. O arrasto do mouse e o gesto nas margens da seção, não.
   */
  function browserScrolls(event: Event, box: HTMLElement): boolean {
    // Só três tipos chegam aqui: `wheel`, `touchmove` e `pointermove`.
    if (event.type === 'pointermove') {
      return false;
    }
    return !event.cancelable || (event.target instanceof Node && box.contains(event.target));
  }

  /**
   * Tira o evento do `Observer` e, quando o navegador não rola a caixa por ele, rola `scrollBy` à
   * mão (0 na zona morta) e cancela o default.
   */
  function take(event: Event, box: HTMLElement, scrollBy: number) {
    consumed.add(event);
    if (!browserScrolls(event, box)) {
      scrollTextBy(box, scrollBy);
      event.preventDefault();
    }
  }

  /**
   * Gesto ainda sem dono: soma o movimento e decide depois da zona morta. Devolve quanto rolar à mão
   * se a caixa ficou com o gesto agora (o movimento da zona morta junto), ou `null`.
   */
  function decide(event: Event, gesture: Gesture, delta: number): number | null {
    const box = scrollableTextBox(event.target);
    if (!box) {
      // Fora do texto ativo, ou texto que cabe na tela: o `Observer` fica com o gesto, como antes.
      if (delta !== 0) {
        gesture.owner = null;
      }
      return null;
    }
    // Antes de qualquer rolagem do gesto: depois, a nativa da zona morta já mudou o `scrollTop`.
    gesture.reach ??= { up: canScrollText(box, -1), down: canScrollText(box, 1) };
    gesture.pending += delta;
    if (Math.abs(gesture.pending) < GESTURE_DEAD_ZONE_PX) {
      take(event, box, 0);
      return null;
    }
    const canScroll = gesture.pending > 0 ? gesture.reach.down : gesture.reach.up;
    gesture.owner = canScroll ? box : null;
    return gesture.pending;
  }

  /**
   * Avança o gesto com o movimento do evento. Enquanto o dono não se decide (zona morta), o evento
   * fica fora do `Observer` sem rolar nada à mão; decidido pela caixa, o navegador rola ou a caixa
   * rola à mão e o evento é consumido.
   */
  function step(event: Event, gesture: Gesture, delta: number) {
    const scrollBy = gesture.owner === undefined ? decide(event, gesture, delta) : delta;
    if (gesture.owner && scrollBy !== null) {
      take(event, gesture.owner, scrollBy);
    }
  }

  const onWheel = (event: WheelEvent) => {
    const time = now();
    if (time - lastWheelAt > WHEEL_GESTURE_GAP_MS) {
      wheel = newGesture();
    }
    lastWheelAt = time;
    step(event, wheel, wheelPixels(event));
  };

  /** Começo de um arrasto (toque ou ponteiro): o dono do gesto se decide depois da zona morta. */
  const press = (y: number) => {
    pressed = true;
    drag = newGesture();
    dragY = y;
  };

  /** Arrastar para cima (y diminui) desce o texto, como a rolagem nativa. */
  const move = (event: Event, y: number) => {
    if (!pressed) {
      return;
    }
    const delta = dragY - y;
    dragY = y;
    step(event, drag, delta);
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
                move(event, touch.clientY);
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
          [
            'pointermove',
            ((event: PointerEvent) => {
              // Botão principal solto (o `pointerup` caiu fora da janela, #477): o arrasto acabou.
              if (!(event.buttons & 1)) {
                release();
                return;
              }
              move(event, event.clientY);
            }) as EventListener,
          ],
          ['pointerup', release],
          ['pointercancel', release],
        ];

  // Captura na janela, o primeiro ponto do caminho do evento: roda antes dos listeners do
  // `Observer` (o do arrasto fica no documento, em captura, então a raiz do Showcase chegaria tarde,
  // #477). Só os de movimento cancelam (`passive: false`, para o `preventDefault` da rolagem à mão
  // valer); começo e fim do gesto são passivos.
  const listeners: Array<[string, EventListener]> = [
    ['wheel', onWheel as EventListener],
    ...dragListeners,
  ];
  for (const [type, listener] of listeners) {
    const passive = !(type === 'wheel' || type.endsWith('move'));
    window.addEventListener(type, listener, { capture: true, passive });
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
