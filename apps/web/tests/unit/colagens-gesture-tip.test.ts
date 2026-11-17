import { afterEach, describe, expect, it } from 'vitest';
import {
  bindGestureTip,
  GESTURE_TIP_OFFSET,
  gestureTipPosition,
} from '../../src/components/pages-content/Colagens/colagens-gesture-tip';

const viewport = { width: 1440, height: 900 };
const tip = { width: 160, height: 50 };

describe('gestureTipPosition (#509)', () => {
  it('fica à direita e abaixo do ponteiro', () => {
    expect(gestureTipPosition({ x: 500, y: 400 }, tip, viewport)).toEqual({
      left: 500 + GESTURE_TIP_OFFSET.x,
      top: 400 + GESTURE_TIP_OFFSET.y,
    });
  });

  it('vira para a esquerda e para cima perto da borda, sem cobrir o ponteiro', () => {
    const pos = gestureTipPosition({ x: 1400, y: 880 }, tip, viewport);
    expect(pos.left + tip.width).toBeLessThanOrEqual(1400);
    expect(pos.top + tip.height).toBeLessThanOrEqual(880);
  });

  it('nunca sai da janela', () => {
    const pos = gestureTipPosition({ x: 2, y: 2 }, { width: 2000, height: 2000 }, viewport);
    expect(pos.left).toBeGreaterThanOrEqual(0);
    expect(pos.top).toBeGreaterThanOrEqual(0);
  });
});

describe('bindGestureTip (#509)', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  function mount() {
    const el = document.createElement('div');
    el.hidden = true;
    document.body.appendChild(el);
    return { el, tip: bindGestureTip(el) };
  }

  const pointer = (pointerType: string, clientX = 300, clientY = 200) =>
    new PointerEvent('pointerdown', { pointerType, clientX, clientY });

  it('aparece com o mouse, acompanha e some ao soltar', () => {
    const { el, tip } = mount();
    tip.start(pointer('mouse'));
    expect(el.hidden).toBe(false);
    expect(el.style.left).toBe(`${300 + GESTURE_TIP_OFFSET.x}px`);
    tip.move(pointer('mouse', 400, 250));
    expect(el.style.top).toBe(`${250 + GESTURE_TIP_OFFSET.y}px`);
    tip.end();
    expect(el.hidden).toBe(true);
  });

  it('no toque não aparece (não existe roda)', () => {
    const { el, tip } = mount();
    tip.start(pointer('touch'));
    tip.move(pointer('touch', 400, 250));
    expect(el.hidden).toBe(true);
    tip.start(pointer('pen'));
    expect(el.hidden).toBe(true);
  });
});
