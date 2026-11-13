import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  bindShowcaseTextScroll,
  canScrollText,
  type ShowcaseTextScroll,
  WHEEL_GESTURE_GAP_MS,
} from '../../src/lib/showcase-text-scroll';

/**
 * #370 — com animação, o gesto rola a caixa do texto longo antes de trocar de seção. O jsdom não
 * faz layout: a altura do conteúdo (`scrollHeight`) e a da caixa (`clientHeight`) são definidas à
 * mão. O arrasto é testado pelos dois caminhos do `Observer`: toque e ponteiro.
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
  function wheel(target: Element, deltaY: number, deltaMode = 0) {
    const event = new WheelEvent('wheel', { deltaY, deltaMode, bubbles: true, cancelable: true });
    target.dispatchEvent(event);
    return event;
  }

  type DragEvents = 'touch' | 'pointer';

  function pressEvent(kind: DragEvents, type: 'down' | 'move' | 'up', clientY: number) {
    const init = { bubbles: true, cancelable: true };
    if (kind === 'pointer') {
      return new PointerEvent(`pointer${type}`, { ...init, clientY, button: 0 });
    }
    const name = type === 'down' ? 'touchstart' : type === 'move' ? 'touchmove' : 'touchend';
    // O jsdom não tem o construtor `Touch`; o `TouchEvent` aceita o objeto com `clientY`.
    const touches = type === 'up' ? [] : [{ clientY } as Touch];
    return new TouchEvent(name, { ...init, touches });
  }

  /** Arrasto vertical (toque ou ponteiro), de `fromY` até `toY` em `steps` movimentos. */
  function drag(kind: DragEvents, target: Element, fromY: number, toY: number, steps = 4) {
    const moves: Event[] = [];
    target.dispatchEvent(pressEvent(kind, 'down', fromY));
    for (let i = 1; i <= steps; i++) {
      const event = pressEvent(kind, 'move', fromY + ((toY - fromY) * i) / steps);
      target.dispatchEvent(event);
      moves.push(event);
    }
    target.dispatchEvent(pressEvent(kind, 'up', toY));
    return moves;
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

  it('the wheel scrolls a long text instead of reaching the Observer', () => {
    const event = wheel(box.querySelector('p') as Element, 120);

    expect(box.scrollTop).toBe(120);
    expect(textScroll.consumes(event)).toBe(true);
    expect(event.defaultPrevented).toBe(true);
  });

  it('the wheel reads the text to the end, and only the next gesture changes section', () => {
    // Um gesto (eventos colados): rola até o fim e o resto do gesto continua com a caixa.
    for (let i = 0; i < 20; i++) {
      clock += 16;
      const event = wheel(box, 120);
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
    const up = wheel(box, -120);
    expect(textScroll.consumes(up)).toBe(true);
    expect(box.scrollTop).toBe(1280);

    box.scrollTop = 0;
    clock += WHEEL_GESTURE_GAP_MS + 1;
    expect(textScroll.consumes(wheel(box, -120))).toBe(false);
  });

  it('a wheel in lines (deltaMode 1) scrolls in pixels', () => {
    wheel(box, 3, 1);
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
      const moves = drag(kind, box, 500, 100);
      expect(box.scrollTop).toBe(400);
      expect(moves.every((event) => textScroll.consumes(event))).toBe(true);
      expect(moves.every((event) => event.defaultPrevented)).toBe(true);

      // Arrasto longo: chega ao fim e o resto do mesmo arrasto não vai ao Observer.
      const long = drag(kind, box, 1500, 0, 10);
      expect(box.scrollTop).toBe(1400);
      expect(long.every((event) => textScroll.consumes(event))).toBe(true);

      const next = drag(kind, box, 500, 100);
      expect(next.some((event) => textScroll.consumes(event))).toBe(false);

      // Arrastar para baixo sobe o texto de volta.
      drag(kind, box, 100, 300);
      expect(box.scrollTop).toBe(1200);
    });
  }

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
