import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  bindShowcaseTextScroll,
  canScrollText,
  GESTURE_DEAD_ZONE_PX,
  type ShowcaseTextScroll,
  WHEEL_GESTURE_GAP_MS,
} from '../../src/lib/showcase-text-scroll';

/**
 * #370 — com animação, o gesto rola a caixa do texto longo antes de trocar de seção. O jsdom não
 * faz layout: a altura do conteúdo (`scrollHeight`) e a da caixa (`clientHeight`) são definidas à
 * mão. O arrasto é testado pelos dois caminhos do `Observer`: toque e ponteiro.
 *
 * #477 — a roda e o toque sobre a caixa ficam com o navegador (sem `preventDefault`, e o jsdom não
 * rola nada sozinho); por isso a rolagem à mão é medida com o gesto nas margens da seção de texto
 * (`textSection`), fora da caixa, e com o arrasto do mouse, que o navegador nunca rola.
 */
describe('bindShowcaseTextScroll', () => {
  let root: HTMLElement;
  let box: HTMLElement;
  let mediaSection: HTMLElement;
  let textSection: HTMLElement;
  let clock: number;
  let textScroll: ShowcaseTextScroll;

  function sizeBox(el: HTMLElement, scrollHeight: number, clientHeight: number) {
    Object.defineProperty(el, 'scrollHeight', { configurable: true, value: scrollHeight });
    Object.defineProperty(el, 'clientHeight', { configurable: true, value: clientHeight });
  }

  function activate(section: HTMLElement) {
    for (const el of root.querySelectorAll('.showcase-section')) {
      el.classList.toggle('showcase-section--active', el === section);
    }
  }

  /** Dispara a roda no alvo, como o navegador (borbulha até a janela); devolve o evento. */
  function wheel(target: Element, deltaY: number, deltaMode = 0, cancelable = true) {
    const event = new WheelEvent('wheel', { deltaY, deltaMode, bubbles: true, cancelable });
    target.dispatchEvent(event);
    return event;
  }

  type DragEvents = 'touch' | 'pointer';

  function pressEvent(kind: DragEvents, type: 'down' | 'move' | 'up', clientY: number) {
    const init = { bubbles: true, cancelable: true };
    if (kind === 'pointer') {
      // `buttons`: o botão principal fica apertado do `pointerdown` ao `pointerup`.
      const buttons = type === 'up' ? 0 : 1;
      return new PointerEvent(`pointer${type}`, { ...init, clientY, button: 0, buttons });
    }
    const name = type === 'down' ? 'touchstart' : type === 'move' ? 'touchmove' : 'touchend';
    // O jsdom não tem o construtor `Touch`; o `TouchEvent` aceita o objeto com `clientY`.
    const touches = type === 'up' ? [] : [{ clientY } as Touch];
    return new TouchEvent(name, { ...init, touches });
  }

  /** Arrasto vertical (toque ou ponteiro), de `fromY` até `toY` em `steps` movimentos. */
  function drag(kind: DragEvents, target: Element, fromY: number, toY: number, steps = 4) {
    const ys = Array.from({ length: steps }, (_, i) => fromY + ((toY - fromY) * (i + 1)) / steps);
    return dragThrough(kind, target, fromY, ys);
  }

  /** Arrasto que passa por cada `y` de `ys`, na ordem; devolve os eventos de movimento. */
  function dragThrough(kind: DragEvents, target: Element, fromY: number, ys: number[]) {
    const moves: Event[] = [];
    target.dispatchEvent(pressEvent(kind, 'down', fromY));
    for (const y of ys) {
      const event = pressEvent(kind, 'move', y);
      target.dispatchEvent(event);
      moves.push(event);
    }
    target.dispatchEvent(pressEvent(kind, 'up', ys.at(-1) ?? fromY));
    return moves;
  }

  /** O alvo em que o arrasto `kind` rola a caixa à mão: o mouse na caixa; o toque, na margem. */
  function manualTarget(kind: DragEvents) {
    return kind === 'pointer' ? box : textSection;
  }

  /** Troca o binding para o arrasto do caminho `kind`. */
  function rebind(kind: DragEvents) {
    textScroll.dispose();
    textScroll = bindShowcaseTextScroll(root, { now: () => clock, dragEvents: kind });
  }

  beforeEach(() => {
    clock = 0;
    root = document.createElement('div');
    root.className = 'showcase-layout';
    const section = (className: string) => {
      const el = document.createElement('section');
      el.className = `showcase-section ${className}`;
      root.append(el);
      return el;
    };
    section('showcase-section--active').append(
      Object.assign(document.createElement('div'), { className: 'showcase-media' })
    );
    const paragraph = Object.assign(document.createElement('p'), {
      className: 'showcase-text__paragraph',
      textContent: 'texto',
    });
    const text = Object.assign(document.createElement('div'), { className: 'showcase-text' });
    text.append(paragraph);
    section('showcase-section--text').append(text);
    document.body.appendChild(root);
    const sections = root.querySelectorAll<HTMLElement>('.showcase-section');
    mediaSection = sections[0];
    textSection = sections[1];
    box = textSection.querySelector<HTMLElement>('.showcase-text') as HTMLElement;
    // Texto de 2000 px numa caixa de 600: 1400 px para rolar.
    sizeBox(box, 2000, 600);
    activate(textSection);
    textScroll = bindShowcaseTextScroll(root, { now: () => clock });
  });

  afterEach(() => {
    textScroll.dispose();
    root.remove();
  });

  it('the wheel over the text box is left to the browser, and the Observer ignores it', () => {
    const event = wheel(box.querySelector('p') as Element, 120);

    expect(textScroll.consumes(event)).toBe(true);
    // Sem `preventDefault`: o navegador rola a caixa, com a rolagem suave dele (#477).
    expect(event.defaultPrevented).toBe(false);
    expect(box.scrollTop).toBe(0);
  });

  it('the wheel on the margins of the text section scrolls the box by hand', () => {
    const event = wheel(textSection, 120);

    expect(box.scrollTop).toBe(120);
    expect(textScroll.consumes(event)).toBe(true);
    expect(event.defaultPrevented).toBe(true);

    // Evento que não dá mais para cancelar: o navegador já está rolando, nada é rolado à mão.
    clock += 16;
    const late = wheel(textSection, 120, 0, false);
    expect(textScroll.consumes(late)).toBe(true);
    expect(box.scrollTop).toBe(120);
  });

  it('the wheel reads the text to the end, and only the next gesture changes section', () => {
    // Um gesto (eventos colados): rola até o fim e o resto do gesto continua com a caixa.
    for (let i = 0; i < 20; i++) {
      clock += 16;
      const event = wheel(textSection, 120);
      expect(textScroll.consumes(event)).toBe(true);
    }
    expect(box.scrollTop).toBe(1400);

    // Gesto seguinte, depois da pausa: o texto já está no fim, então o evento vai ao Observer.
    clock += WHEEL_GESTURE_GAP_MS + 1;
    const next = wheel(box, 120);
    expect(textScroll.consumes(next)).toBe(false);
    expect(next.defaultPrevented).toBe(false);
    expect(box.scrollTop).toBe(1400);
  });

  it('going up, the wheel scrolls back to the start before changing section', () => {
    box.scrollTop = 1400;
    const up = wheel(textSection, -120);
    expect(textScroll.consumes(up)).toBe(true);
    expect(box.scrollTop).toBe(1280);

    box.scrollTop = 0;
    clock += WHEEL_GESTURE_GAP_MS + 1;
    expect(textScroll.consumes(wheel(box, -120))).toBe(false);
  });

  it('a wheel in lines (deltaMode 1) scrolls in pixels', () => {
    wheel(textSection, 3, 1);
    expect(box.scrollTop).toBe(48);
  });

  it('a text that fits the screen changes section on the first gesture (as before)', () => {
    sizeBox(box, 600, 600);
    const event = wheel(box, 120);
    expect(textScroll.consumes(event)).toBe(false);
    expect(event.defaultPrevented).toBe(false);
    expect(box.scrollTop).toBe(0);
  });

  it('a gesture that started at the end keeps changing sections, even after a reversal', () => {
    box.scrollTop = 1400;
    expect(textScroll.consumes(wheel(box, 120))).toBe(false);
    clock += 16;
    // Mesmo gesto, voltando: continua com o Observer (o dono se decide no primeiro movimento).
    expect(textScroll.consumes(wheel(box, -120))).toBe(false);
    expect(box.scrollTop).toBe(1400);
  });

  for (const kind of ['touch', 'pointer'] as const) {
    it(`dragging up (${kind}) scrolls the text down, and only the next drag changes section`, () => {
      rebind(kind);
      const target = manualTarget(kind);
      const moves = drag(kind, target, 500, 100);
      expect(box.scrollTop).toBe(400);
      expect(moves.every((event) => textScroll.consumes(event))).toBe(true);
      expect(moves.every((event) => event.defaultPrevented)).toBe(true);

      // Arrasto longo: chega ao fim e o resto do mesmo arrasto não vai ao Observer.
      const long = drag(kind, target, 1500, 0, 10);
      expect(box.scrollTop).toBe(1400);
      expect(long.every((event) => textScroll.consumes(event))).toBe(true);

      const next = drag(kind, target, 500, 100);
      expect(next.some((event) => textScroll.consumes(event))).toBe(false);

      // Arrastar para baixo sobe o texto de volta.
      drag(kind, target, 100, 300);
      expect(box.scrollTop).toBe(1200);
    });

    // #477, zona morta: o tremor de 1 px na direção que a caixa não rola não decide o gesto.
    it(`a ${kind} drag that starts with 1 px the other way at the start of the text still scrolls it`, () => {
      rebind(kind);
      const moves = dragThrough(kind, manualTarget(kind), 500, [501, 490, 450, 400]);
      expect(moves.every((event) => textScroll.consumes(event))).toBe(true);
      expect(box.scrollTop).toBe(100);
    });

    it(`a ${kind} drag that starts with 1 px the other way at the end of the text still scrolls it`, () => {
      rebind(kind);
      box.scrollTop = 1400;
      const moves = dragThrough(kind, manualTarget(kind), 500, [499, 510, 550, 600]);
      expect(moves.every((event) => textScroll.consumes(event))).toBe(true);
      expect(box.scrollTop).toBe(1300);
    });
  }

  it('a touch over the text box is left to the browser (inertia), and the Observer ignores it', () => {
    rebind('touch');
    // Começa com 1 px para cima, que a caixa no início não rola: nem assim o gesto vai ao Observer.
    const moves = dragThrough('touch', box, 500, [501, 490, 300, 100]);
    expect(moves.every((event) => textScroll.consumes(event))).toBe(true);
    expect(moves.some((event) => event.defaultPrevented)).toBe(false);
    expect(box.scrollTop).toBe(0);
  });

  it('a trackpad wheel that the browser takes to the end inside the dead zone stays with the box', () => {
    // A 4 px do fim: o navegador rola esses 4 px já na zona morta, antes de o dono se decidir.
    box.scrollTop = 1396;
    clock += 16;
    const first = wheel(box, 3);
    box.scrollTop = 1399;
    const rest = [6, 10, 10].map((deltaY) => {
      clock += 16;
      return wheel(box, deltaY);
    });
    // O gesto começou com a caixa rolável para baixo: fica com ela até o fim, sem trocar de seção.
    expect([first, ...rest].every((event) => textScroll.consumes(event))).toBe(true);

    // Só o gesto seguinte, com o texto no fim, vai ao Observer.
    clock += WHEEL_GESTURE_GAP_MS + 1;
    expect(textScroll.consumes(wheel(box, 120))).toBe(false);
  });

  it('a dead zone that ends toward the end of the text decides for the Observer', () => {
    box.scrollTop = 1400;
    const held = [3, 3].map((deltaY) => {
      clock += 16;
      return wheel(box, deltaY);
    });
    // Abaixo de 8 px, nada se decide: o Observer não vê o tremor.
    expect(held.every((event) => textScroll.consumes(event))).toBe(true);
    // Aos 9 px somados para baixo, com o texto no fim: o evento que decide e os seguintes são dele.
    const after = [3, 120].map((deltaY) => {
      clock += 16;
      return wheel(box, deltaY);
    });
    expect(after.some((event) => textScroll.consumes(event))).toBe(false);
    expect(after.some((event) => event.defaultPrevented)).toBe(false);
    expect(box.scrollTop).toBe(1400);
  });

  it('a native touch keeps the gesture after the box reaches its end, until the next touch', () => {
    rebind('touch');
    box.dispatchEvent(pressEvent('touch', 'down', 700));
    const moves = [600, 500].map((y) => {
      const event = pressEvent('touch', 'move', y);
      box.dispatchEvent(event);
      return event;
    });
    // O navegador levou a caixa ao fim no meio do gesto; o dedo continua subindo.
    box.scrollTop = 1400;
    for (const y of [400, 300, 200]) {
      const event = pressEvent('touch', 'move', y);
      box.dispatchEvent(event);
      moves.push(event);
    }
    box.dispatchEvent(pressEvent('touch', 'up', 200));
    expect(moves.every((event) => textScroll.consumes(event))).toBe(true);
    expect(moves.some((event) => event.defaultPrevented)).toBe(false);

    // O toque seguinte, com o texto no fim, troca de seção.
    const next = drag('touch', box, 500, 100);
    expect(next.some((event) => textScroll.consumes(event))).toBe(false);
  });

  it('the wheel that starts with 1 px the other way still scrolls the text (dead zone)', () => {
    const events = [-1, 3, 6, 120].map((deltaY) => {
      clock += 16;
      return wheel(textSection, deltaY);
    });
    expect(events.every((event) => textScroll.consumes(event))).toBe(true);
    // Decidido aos 8 px somados (-1 + 3 + 6), que rolam junto com o resto do gesto.
    expect(box.scrollTop).toBe(128);
  });

  it(`a movement under ${GESTURE_DEAD_ZONE_PX} px decides nothing: no scroll, no section change`, () => {
    rebind('pointer');
    const moves = dragThrough('pointer', box, 500, [497, 494]);
    expect(moves.every((event) => textScroll.consumes(event))).toBe(true);
    expect(box.scrollTop).toBe(0);

    // Com o texto que cabe na tela não há zona morta: o primeiro movimento vai ao Observer.
    sizeBox(box, 600, 600);
    const fits = dragThrough('pointer', box, 500, [497]);
    expect(textScroll.consumes(fits[0])).toBe(false);
  });

  it('a pointermove without the main button pressed does not scroll (pointerup lost)', () => {
    rebind('pointer');
    // Apertou na caixa e soltou fora da janela: o `pointerup` nunca chegou.
    box.dispatchEvent(pressEvent('pointer', 'down', 500));
    const loose = new PointerEvent('pointermove', {
      bubbles: true,
      cancelable: true,
      clientY: 100,
      buttons: 0,
    });
    box.dispatchEvent(loose);
    expect(textScroll.consumes(loose)).toBe(false);
    expect(box.scrollTop).toBe(0);

    // Nem depois, com o botão apertado de novo sem um `pointerdown`: o arrasto já acabou.
    box.dispatchEvent(pressEvent('pointer', 'move', 50));
    expect(box.scrollTop).toBe(0);
  });

  it('only the active text section counts: media sections and the page chrome do not scroll it', () => {
    const outside = document.createElement('button');
    document.body.appendChild(outside);
    expect(textScroll.consumes(wheel(outside, 120))).toBe(false);
    outside.remove();

    activate(mediaSection);
    clock += WHEEL_GESTURE_GAP_MS + 1;
    expect(textScroll.consumes(wheel(mediaSection, 120))).toBe(false);
    clock += WHEEL_GESTURE_GAP_MS + 1;
    expect(textScroll.consumes(wheel(box, 120))).toBe(false);
    expect(box.scrollTop).toBe(0);
  });

  it('after dispose, nothing is scrolled', () => {
    textScroll.dispose();
    const event = wheel(box, 120);
    expect(textScroll.consumes(event)).toBe(false);
    expect(box.scrollTop).toBe(0);
  });
});

describe('canScrollText', () => {
  it('knows whether the box can still scroll in each direction', () => {
    const box = document.createElement('div');
    Object.defineProperty(box, 'scrollHeight', { value: 1000 });
    Object.defineProperty(box, 'clientHeight', { value: 400 });

    expect(canScrollText(box, 1)).toBe(true);
    expect(canScrollText(box, -1)).toBe(false);
    box.scrollTop = 600;
    expect(canScrollText(box, 1)).toBe(false);
    expect(canScrollText(box, -1)).toBe(true);
    expect(canScrollText(box, 0)).toBe(false);
  });
});
