import { afterEach, describe, expect, it, vi } from 'vitest';
import { COLAGENS_STORAGE_KEY } from '../../src/components/ui/CollageEditable/collage-play-persist';
import {
  COLAGENS_SCALE_MAX,
  COLAGENS_SCALE_MIN,
  initColagensCompositions,
  resetColagensCompositions,
} from '../../src/components/ui/DragComposition/colagens-compositions';

function pointerDown(el: HTMLElement, init: PointerEventInit = {}) {
  el.dispatchEvent(
    new PointerEvent('pointerdown', {
      bubbles: true,
      cancelable: true,
      button: 0,
      pointerId: 1,
      clientX: 40,
      clientY: 40,
      ...init,
    })
  );
}

function pointerMove(init: PointerEventInit = {}) {
  window.dispatchEvent(
    new PointerEvent('pointermove', {
      bubbles: true,
      cancelable: true,
      pointerId: 1,
      clientX: 90,
      clientY: 100,
      ...init,
    })
  );
}

function pointerUp(init: PointerEventInit = {}) {
  window.dispatchEvent(
    new PointerEvent('pointerup', {
      bubbles: true,
      cancelable: true,
      pointerId: 1,
      clientX: 90,
      clientY: 100,
      ...init,
    })
  );
}

function mockRect(
  el: HTMLElement,
  box: { left: number; top: number; width: number; height: number }
) {
  el.getBoundingClientRect = () =>
    ({
      x: box.left,
      y: box.top,
      left: box.left,
      top: box.top,
      width: box.width,
      height: box.height,
      right: box.left + box.width,
      bottom: box.top + box.height,
      toJSON() {
        return {};
      },
    }) as DOMRect;
}

function makePiece(id: string, rotation = -12, scale = 1): HTMLElement {
  const el = document.createElement('div');
  el.className = 'drag-composition colagens__piece';
  el.dataset.colagensPiece = id;
  el.dataset.rotation = String(rotation);
  el.dataset.scale = String(scale);

  const chrome = document.createElement('div');
  chrome.className = 'drag-composition__chrome';

  const rotateWrap = document.createElement('div');
  rotateWrap.className = 'rotate-composition';
  rotateWrap.dataset.rotateComposition = '';
  const rotate = document.createElement('button');
  rotate.type = 'button';
  rotate.className = 'rotate-composition__handle';
  rotate.dataset.colagensRotate = '';
  rotate.setAttribute('aria-label', `Girar ${id}`);
  rotateWrap.appendChild(rotate);

  const resizeWrap = document.createElement('div');
  resizeWrap.className = 'resize-composition';
  resizeWrap.dataset.resizeComposition = '';
  const slider = document.createElement('input');
  slider.type = 'range';
  slider.className = 'resize-composition__slider';
  slider.dataset.colagensScale = '';
  slider.min = String(COLAGENS_SCALE_MIN);
  slider.max = String(COLAGENS_SCALE_MAX);
  slider.step = '0.01';
  slider.value = String(scale);
  slider.setAttribute('aria-label', `Tamanho — ${id}`);
  resizeWrap.appendChild(slider);

  chrome.append(rotateWrap, resizeWrap);

  const visual = document.createElement('div');
  visual.className = 'drag-composition__visual';
  visual.dataset.colagensVisual = '';
  visual.style.transform = `rotate(${rotation}deg) scale(${scale})`;
  visual.innerHTML = '<img alt="" />';

  el.append(chrome, visual);
  return el;
}

function mountBoard(ids = ['flor-suave']) {
  const board = document.createElement('div');
  board.className = 'collage';
  mockRect(board, { left: 0, top: 0, width: 800, height: 600 });
  const items = ids.map((id, index) => {
    const item = makePiece(id);
    mockRect(item, { left: 80 + index * 40, top: 60, width: 120, height: 120 });
    const visual = item.querySelector<HTMLElement>('[data-colagens-visual]');
    if (visual) {
      mockRect(visual, { left: 80 + index * 40, top: 60, width: 120, height: 120 });
    }
    board.appendChild(item);
    return item;
  });
  document.body.appendChild(board);
  return { board, items };
}

describe('Colagens compositions', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    localStorage.clear();
    vi.useRealTimers();
  });

  it('drags from the visual and bakes left/top', () => {
    const { items } = mountBoard();
    const [flor] = items;
    const visual = flor.querySelector<HTMLElement>('[data-colagens-visual]');
    if (!visual) {
      throw new Error('missing visual');
    }

    initColagensCompositions(document, COLAGENS_STORAGE_KEY);
    pointerDown(visual, { clientX: 100, clientY: 80 });
    pointerMove({ clientX: 160, clientY: 140 });
    pointerUp({ clientX: 160, clientY: 140 });

    expect(flor.style.left).toBe('140px');
    expect(flor.style.top).toBe('120px');
  });

  it('rotates from the icon without putting transform on chrome', () => {
    const { items } = mountBoard();
    const [flor] = items;
    const visual = flor.querySelector<HTMLElement>('[data-colagens-visual]');
    const chrome = flor.querySelector<HTMLElement>('.drag-composition__chrome');
    const handle = flor.querySelector<HTMLButtonElement>('[data-colagens-rotate]');
    if (!visual || !chrome || !handle) {
      throw new Error('missing rotate chrome');
    }

    initColagensCompositions(document);
    const before = Number(flor.dataset.rotation);

    pointerDown(handle, { clientX: 200, clientY: 120 });
    pointerMove({ clientX: 140, clientY: 40 });
    pointerUp({ clientX: 140, clientY: 40 });

    expect(Number(flor.dataset.rotation)).not.toBe(before);
    expect(visual.style.transform).toContain('rotate(');
    expect(chrome.style.transform).toBe('');
  });

  it('scales from the vertical slider and clamps to bounds', () => {
    const { items } = mountBoard();
    const [flor] = items;
    const visual = flor.querySelector<HTMLElement>('[data-colagens-visual]');
    const slider = flor.querySelector<HTMLInputElement>('[data-colagens-scale]');
    if (!visual || !slider) {
      throw new Error('missing scale slider');
    }

    initColagensCompositions(document);
    slider.value = '2.5';
    slider.dispatchEvent(new Event('input', { bubbles: true }));

    expect(Number(flor.dataset.scale)).toBe(2.5);
    expect(visual.style.transform).toContain('scale(2.5)');

    slider.value = '9';
    slider.dispatchEvent(new Event('input', { bubbles: true }));
    expect(Number(flor.dataset.scale)).toBe(COLAGENS_SCALE_MAX);
  });

  it('scales from vertical pointer drag on the slider track', () => {
    const { items } = mountBoard();
    const [flor] = items;
    const visual = flor.querySelector<HTMLElement>('[data-colagens-visual]');
    const track = flor.querySelector<HTMLElement>('[data-resize-composition]');
    if (!visual || !track) {
      throw new Error('missing scale track');
    }

    mockRect(track, { left: 200, top: 40, width: 20, height: 100 });
    initColagensCompositions(document);

    pointerDown(track, { clientX: 210, clientY: 40 });
    pointerUp({ clientX: 210, clientY: 40 });
    expect(Number(flor.dataset.scale)).toBe(COLAGENS_SCALE_MAX);

    pointerDown(track, { clientX: 210, clientY: 140, pointerId: 2 });
    pointerMove({ clientX: 210, clientY: 140, pointerId: 2 });
    pointerUp({ clientX: 210, clientY: 140, pointerId: 2 });
    expect(Number(flor.dataset.scale)).toBe(COLAGENS_SCALE_MIN);
  });

  it('persists layout including scale and restores after reset', () => {
    const { board, items } = mountBoard();
    const [flor] = items;
    const visual = flor.querySelector<HTMLElement>('[data-colagens-visual]');
    const slider = flor.querySelector<HTMLInputElement>('[data-colagens-scale]');
    if (!visual || !slider) {
      throw new Error('missing piece chrome');
    }

    initColagensCompositions(document, COLAGENS_STORAGE_KEY);
    pointerDown(visual, { clientX: 100, clientY: 80 });
    pointerMove({ clientX: 150, clientY: 110 });
    pointerUp({ clientX: 150, clientY: 110 });
    slider.value = '1.4';
    slider.dispatchEvent(new Event('change', { bubbles: true }));

    const stored = JSON.parse(String(localStorage.getItem(COLAGENS_STORAGE_KEY))) as {
      pieces: Array<{ id: string; scale?: number; moved: boolean }>;
    };
    expect(stored.pieces[0]?.id).toBe('flor-suave');
    expect(stored.pieces[0]?.moved).toBe(true);
    expect(stored.pieces[0]?.scale).toBe(1.4);

    const movedLeft = flor.style.left;
    resetColagensCompositions(board, COLAGENS_STORAGE_KEY);
    expect(localStorage.getItem(COLAGENS_STORAGE_KEY)).toBeNull();
    expect(flor.style.left).not.toBe(movedLeft);
    expect(Number(flor.dataset.scale)).toBe(1);
  });

  it('brings a dragged piece to the front', () => {
    const { board, items } = mountBoard(['flor-suave', 'polaroid']);
    const visual = items[1]?.querySelector<HTMLElement>('[data-colagens-visual]');
    if (!visual) {
      throw new Error('missing visual');
    }

    initColagensCompositions(document);
    pointerDown(visual, { clientX: 140, clientY: 80 });
    pointerUp({ clientX: 140, clientY: 80 });

    expect(board.lastElementChild).toBe(items[1]);
    expect(Number.parseInt(items[1].style.zIndex, 10)).toBeGreaterThan(20);
  });
});
