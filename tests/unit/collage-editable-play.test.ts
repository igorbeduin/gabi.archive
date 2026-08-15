import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  COLAGENS_STORAGE_KEY,
  COLLAGE_IMAGE_CONFIG,
  COLLAGE_NAV_CONFIG,
  initCollageEditable,
  PLAY_PERSIST_DEBOUNCE_MS,
  resetCollageEditable,
} from '../../src/components/ui/CollageEditable/collage-editable';

function makePassthroughItem(id: string, config = COLLAGE_IMAGE_CONFIG): HTMLElement {
  const el = document.createElement('div');
  el.className = 'collage-editable collage__polaroid';
  el.dataset.collageEditorItem = id;
  el.dataset.collageConfig = JSON.stringify(config);
  el.dataset.rotation = String(config.rotation?.default ?? 0);
  el.dataset.scale = String(config.scale?.default ?? 1);

  const visual = document.createElement('div');
  visual.className = 'collage-editable__visual';
  visual.dataset.collageDragHandle = 'true';
  visual.innerHTML = '<img alt="" />';
  el.appendChild(visual);
  return el;
}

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

function mountPlayCollage(ids = ['flor-suave']) {
  const collage = document.createElement('div');
  collage.className = 'collage';
  mockRect(collage, { left: 0, top: 0, width: 800, height: 600 });
  const items = ids.map((id, index) => {
    const item = makePassthroughItem(id);
    mockRect(item, { left: 80 + index * 40, top: 60, width: 120, height: 120 });
    collage.appendChild(item);
    return item;
  });
  document.body.appendChild(collage);
  return { collage, items };
}

describe('CollageEditable play mode', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    localStorage.clear();
    vi.useRealTimers();
  });

  it('does not mount debug chrome and marks items interactive', () => {
    const collage = document.createElement('div');
    collage.className = 'collage';
    const item = makePassthroughItem('flor-suave');
    collage.appendChild(item);
    document.body.appendChild(collage);

    const dispose = initCollageEditable(document, { mode: 'play' });

    expect(item.querySelector('[data-collage-controls]')).toBeNull();
    expect(item.classList.contains('collage-editable--interactive')).toBe(true);
    expect(item.querySelector('[data-collage-rotate-handle]')).toBeTruthy();

    dispose();
    expect(item.classList.contains('collage-editable--interactive')).toBe(false);
    expect(item.querySelector('[data-collage-rotate-handle]')).toBeNull();
  });

  it('brings a piece to the front on pointerdown', () => {
    const collage = document.createElement('div');
    collage.className = 'collage';
    const back = makePassthroughItem('back');
    const front = makePassthroughItem('front');
    collage.appendChild(back);
    collage.appendChild(front);
    document.body.appendChild(collage);

    initCollageEditable(document, { mode: 'play' });

    const backHandle = back.querySelector<HTMLElement>('[data-collage-drag-handle]');
    if (!backHandle) {
      throw new Error('missing drag handle');
    }
    pointerDown(backHandle);

    expect(collage.lastElementChild).toBe(back);
    expect(Number(back.style.zIndex)).toBeGreaterThan(Number(front.style.zIndex || '0'));
  });

  it('rotates on wheel', () => {
    const collage = document.createElement('div');
    collage.className = 'collage';
    const item = makePassthroughItem('estrela');
    collage.appendChild(item);
    document.body.appendChild(collage);

    initCollageEditable(document, { mode: 'play' });

    const before = Number(item.dataset.rotation ?? '0');
    item.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: 120 }));

    expect(Number(item.dataset.rotation)).not.toBe(before);
  });

  it('saves layout on pointerup, not on every pointermove', () => {
    const { items } = mountPlayCollage();
    const item = items[0];
    const handle = item.querySelector<HTMLElement>('[data-collage-drag-handle]');
    if (!handle) {
      throw new Error('missing drag handle');
    }

    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    const dispose = initCollageEditable(document, {
      mode: 'play',
      persistKey: COLAGENS_STORAGE_KEY,
    });

    pointerDown(handle);
    pointerMove({ clientX: 70, clientY: 80 });
    pointerMove({ clientX: 90, clientY: 100 });
    expect(setItem).not.toHaveBeenCalled();

    pointerUp();
    expect(setItem).toHaveBeenCalledTimes(1);
    expect(setItem.mock.calls[0]?.[0]).toBe(COLAGENS_STORAGE_KEY);

    const saved = JSON.parse(String(localStorage.getItem(COLAGENS_STORAGE_KEY))) as {
      pieces: Array<{ id: string; moved: boolean; x: number; y: number; rotation: number }>;
    };
    expect(saved.pieces[0]?.id).toBe('flor-suave');
    expect(saved.pieces[0]?.moved).toBe(true);
    expect(saved.pieces[0]?.x).toBeGreaterThan(80);

    dispose();
    setItem.mockRestore();
  });

  it('restores position, rotation, and stack order from localStorage', () => {
    const first = mountPlayCollage(['flor-suave', 'polaroid']);
    const handle = first.items[0].querySelector<HTMLElement>('[data-collage-drag-handle]');
    if (!handle) {
      throw new Error('missing drag handle');
    }

    const dispose = initCollageEditable(document, {
      mode: 'play',
      persistKey: COLAGENS_STORAGE_KEY,
    });
    pointerDown(handle);
    pointerMove();
    pointerUp();
    const left = first.items[0].style.left;
    const top = first.items[0].style.top;
    const z = first.items[0].style.zIndex;
    dispose();
    document.body.innerHTML = '';

    const second = mountPlayCollage(['flor-suave', 'polaroid']);
    initCollageEditable(document, { mode: 'play', persistKey: COLAGENS_STORAGE_KEY });

    expect(second.items[0].style.left).toBe(left);
    expect(second.items[0].style.top).toBe(top);
    expect(second.items[0].style.zIndex).toBe(z);
    expect(second.collage.lastElementChild).toBe(second.items[0]);
  });

  it('reset restores the CSS layout and clears saved state', () => {
    const { collage, items } = mountPlayCollage(['flor-suave', 'polaroid']);
    const flor = items[0];
    const handle = flor.querySelector<HTMLElement>('[data-collage-drag-handle]');
    if (!handle) {
      throw new Error('missing drag handle');
    }

    initCollageEditable(document, { mode: 'play', persistKey: COLAGENS_STORAGE_KEY });
    pointerDown(handle);
    pointerMove();
    pointerUp();
    expect(flor.style.left).not.toBe('');
    expect(localStorage.getItem(COLAGENS_STORAGE_KEY)).toBeTruthy();

    resetCollageEditable(document, COLAGENS_STORAGE_KEY);

    expect(localStorage.getItem(COLAGENS_STORAGE_KEY)).toBeNull();
    expect(flor.style.left).toBe('');
    expect(flor.style.top).toBe('');
    expect(flor.style.zIndex).toBe('');
    expect(collage.firstElementChild).toBe(flor);
  });

  it('debounces wheel persistence', () => {
    vi.useFakeTimers();
    const { items } = mountPlayCollage(['estrela']);
    const item = items[0];
    const setItem = vi.spyOn(Storage.prototype, 'setItem');

    initCollageEditable(document, { mode: 'play', persistKey: COLAGENS_STORAGE_KEY });
    item.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: 120 }));
    item.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: 120 }));
    expect(setItem).not.toHaveBeenCalled();

    vi.advanceTimersByTime(PLAY_PERSIST_DEBOUNCE_MS);
    expect(setItem).toHaveBeenCalledTimes(1);

    const saved = JSON.parse(String(localStorage.getItem(COLAGENS_STORAGE_KEY))) as {
      pieces: Array<{ rotation: number }>;
    };
    expect(saved.pieces[0]?.rotation).not.toBe(0);
    setItem.mockRestore();
  });

  it('does not write gabi:colagens without persistKey', () => {
    const { items } = mountPlayCollage();
    const handle = items[0].querySelector<HTMLElement>('[data-collage-drag-handle]');
    if (!handle) {
      throw new Error('missing drag handle');
    }

    initCollageEditable(document, { mode: 'play' });
    pointerDown(handle);
    pointerMove();
    pointerUp();
    expect(localStorage.getItem(COLAGENS_STORAGE_KEY)).toBeNull();
  });

  it('play init on a nested stage does not bind items outside it', () => {
    const outer = document.createElement('div');
    outer.className = 'collage';
    const stage = document.createElement('div');
    stage.className = 'collage';
    stage.id = 'home-collage-stage';
    const piece = makePassthroughItem('main');
    const nav = makePassthroughItem('nav', COLLAGE_NAV_CONFIG);
    nav.className = 'collage-editable collage__nav-editor';
    stage.appendChild(piece);
    outer.append(stage, nav);
    document.body.appendChild(outer);

    initCollageEditable(stage, { mode: 'play' });

    expect(piece.classList.contains('collage-editable--interactive')).toBe(true);
    expect(piece.querySelector('[data-collage-rotate-handle]')).toBeTruthy();
    expect(nav.classList.contains('collage-editable--interactive')).toBe(false);
    expect(nav.dataset.collageEditorBound).toBeUndefined();
    expect(nav.querySelector('[data-collage-controls]')).toBeNull();
  });
});
