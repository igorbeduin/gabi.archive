import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  applyCollageItemZIndex,
  COLAGENS_STORAGE_KEY,
  COLLAGE_IMAGE_CONFIG,
  COLLAGE_NAV_CONFIG,
  clearCollageEditingState,
  HOME_COLLAGE_STORAGE_KEY,
  initCollageEditable,
  loadHomeCollageLayout,
  placeCollageInspector,
  readCollageItemParams,
  readCollageItemZ,
  resetCollageEditable,
  saveHomeCollageItem,
  saveHomeCollageLayout,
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
  visual.innerHTML = '<img alt="" />';
  el.appendChild(visual);

  if (config.drag !== false) {
    const handle = document.createElement('button');
    handle.type = 'button';
    handle.className = 'collage-editable__drag-handle';
    handle.dataset.collageDragHandle = 'true';
    handle.setAttribute('aria-label', `Arrastar ${id}`);
    el.appendChild(handle);
  }

  return el;
}

function itemInspector(item: HTMLElement): HTMLElement | null {
  const id = item.dataset.collageEditorItem ?? '';
  const collage = item.closest('.collage');
  if (id && collage) {
    const onStage = collage.querySelector<HTMLElement>(`[data-collage-inspector="${id}"]`);
    if (onStage) {
      return onStage;
    }
  }
  return item.querySelector<HTMLElement>('[data-collage-inspector]');
}

function itemChrome<T extends Element>(item: HTMLElement, selector: string): T | null {
  return (itemInspector(item)?.querySelector<T>(selector) ??
    item.querySelector<T>(selector)) as T | null;
}

function collageItems(collage: HTMLElement): HTMLElement[] {
  return [...collage.querySelectorAll<HTMLElement>('[data-collage-editor-item]')];
}

function pressEditToggle(item: HTMLElement): void {
  const toggle = itemChrome<HTMLButtonElement>(item, '[data-collage-edit-toggle]');
  if (!toggle) {
    throw new Error('missing edit toggle');
  }
  toggle.click();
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
  collage.dataset.collageHud = 'on';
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
    expect(itemChrome(item, '[data-collage-rotate-handle]')).toBeTruthy();
    expect(itemChrome(item, '[data-collage-rotation-input]')).toBeTruthy();
    expect(itemChrome(item, '[data-collage-scale-chrome]')).toBeTruthy();

    dispose();
    expect(item.classList.contains('collage-editable--interactive')).toBe(false);
    expect(itemChrome(item, '[data-collage-rotate-handle]')).toBeNull();
    expect(itemChrome(item, '[data-collage-rotation-input]')).toBeNull();
    expect(itemChrome(item, '[data-collage-scale-chrome]')).toBeNull();
  });

  it('mounts scale chrome only when config.scale exists', () => {
    const collage = document.createElement('div');
    collage.className = 'collage';
    const withScale = makePassthroughItem('img', COLLAGE_IMAGE_CONFIG);
    const navOnly = makePassthroughItem('nav', COLLAGE_NAV_CONFIG);
    collage.append(withScale, navOnly);
    document.body.appendChild(collage);

    initCollageEditable(document, { mode: 'play' });

    expect(itemChrome(withScale, '[data-collage-scale-chrome]')).toBeTruthy();
    expect(itemChrome(navOnly, '[data-collage-scale-chrome]')).toBeNull();
  });

  it('mounts rotation input only when config.rotation exists', () => {
    const collage = document.createElement('div');
    collage.className = 'collage';
    const withRotation = makePassthroughItem('img', COLLAGE_IMAGE_CONFIG);
    const navOnly = makePassthroughItem('nav', COLLAGE_NAV_CONFIG);
    collage.append(withRotation, navOnly);
    document.body.appendChild(collage);

    initCollageEditable(document, { mode: 'play' });

    expect(itemChrome(withRotation, '[data-collage-rotation-input]')).toBeTruthy();
    expect(itemChrome(navOnly, '[data-collage-rotation-input]')).toBeNull();
  });

  it('commits rotation via play input on blur and clamps to config bounds', () => {
    const collage = document.createElement('div');
    collage.className = 'collage';
    mockRect(collage, { left: 0, top: 0, width: 800, height: 600 });
    const narrowRotation = {
      ...COLLAGE_IMAGE_CONFIG,
      rotation: { min: -90, max: 90, step: 1, default: 0 },
    };
    const item = makePassthroughItem('flor', narrowRotation);
    mockRect(item, { left: 80, top: 60, width: 120, height: 120 });
    collage.appendChild(item);
    document.body.appendChild(collage);

    initCollageEditable(document, { mode: 'play' });

    const visual = item.querySelector<HTMLElement>('.collage-editable__visual');
    const input = itemChrome<HTMLInputElement>(item, '[data-collage-rotation-input]');
    if (!visual || !input) {
      throw new Error('missing rotation chrome');
    }

    input.value = '120';
    input.dispatchEvent(new FocusEvent('blur', { bubbles: true }));

    expect(Number(item.dataset.rotation)).toBe(90);
    expect(input.value).toBe('90');
    expect(visual.style.transform).toContain('rotate(90deg)');

    input.value = '-45';
    input.focus();
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));

    expect(Number(item.dataset.rotation)).toBe(-45);
    expect(input.value).toBe('-45');
  });

  it('syncs rotation input when rotating via handle', () => {
    const { collage, items } = mountPlayCollage(['flor']);
    const item = items[0];
    mockRect(item, { left: 80, top: 60, width: 120, height: 120 });
    const visual = item.querySelector<HTMLElement>('.collage-editable__visual');
    if (visual) {
      mockRect(visual, { left: 80, top: 60, width: 120, height: 120 });
    }

    initCollageEditable(collage, { mode: 'play' });
    pressEditToggle(item);

    const handle = itemChrome<HTMLButtonElement>(item, '[data-collage-rotate-handle]');
    const input = itemChrome<HTMLInputElement>(item, '[data-collage-rotation-input]');
    if (!handle || !input) {
      throw new Error('missing rotation chrome');
    }

    pointerDown(handle, { clientX: 140, clientY: 60 });
    pointerMove({ clientX: 80, clientY: 120 });
    pointerUp({ clientX: 80, clientY: 120 });

    expect(Number(item.dataset.rotation)).not.toBe(0);
    expect(input.value).toBe(String(Number(item.dataset.rotation)));
  });

  it('does not cap scale at a fixed maximum in play mode', () => {
    const collage = document.createElement('div');
    collage.className = 'collage';
    mockRect(collage, { left: 0, top: 0, width: 800, height: 600 });
    const item = makePassthroughItem('flor');
    item.dataset.scale = '2.5';
    mockRect(item, { left: 80, top: 60, width: 120, height: 120 });
    collage.appendChild(item);
    document.body.appendChild(collage);

    initCollageEditable(document, { mode: 'play' });

    const inc = itemChrome<HTMLButtonElement>(item, '[data-collage-scale-inc]');
    const input = itemChrome<HTMLInputElement>(item, '[data-collage-scale-input]');
    if (!inc || !input) {
      throw new Error('missing scale chrome');
    }

    expect(input.max).toBe('');
    inc.click();
    expect(Number(item.dataset.scale)).toBeCloseTo(2.51, 5);
  });

  it('steps scale via play chrome and keeps dump field in sync', () => {
    const collage = document.createElement('div');
    collage.className = 'collage';
    mockRect(collage, { left: 0, top: 0, width: 800, height: 600 });
    const item = makePassthroughItem('flor');
    mockRect(item, { left: 80, top: 60, width: 120, height: 120 });
    collage.appendChild(item);
    document.body.appendChild(collage);

    initCollageEditable(document, { mode: 'play' });

    const visual = item.querySelector<HTMLElement>('.collage-editable__visual');
    const inc = itemChrome<HTMLButtonElement>(item, '[data-collage-scale-inc]');
    const input = itemChrome<HTMLInputElement>(item, '[data-collage-scale-input]');
    if (!visual || !inc || !input) {
      throw new Error('missing scale chrome');
    }

    const before = Number(item.dataset.scale ?? '1');
    inc.click();

    expect(Number(item.dataset.scale)).toBeCloseTo(before + 0.01, 5);
    expect(input.value).toBe(String(Number(item.dataset.scale)));
    expect(visual.style.transform).toContain(`scale(${item.dataset.scale})`);
  });

  it('brings a piece to the front on pointerdown', () => {
    const { collage, items } = mountPlayCollage(['back', 'front']);
    const back = items[0];
    const front = items[1];

    initCollageEditable(collage, { mode: 'play' });
    pressEditToggle(back);

    const backHandle = itemChrome<HTMLElement>(back, '[data-collage-drag-handle]');
    if (!backHandle) {
      throw new Error('missing drag handle');
    }
    pointerDown(backHandle);

    expect(collageItems(collage).at(-1)).toBe(back);
    const backZ = back.querySelector<HTMLElement>('.collage-editable__visual')?.style.zIndex ?? '';
    const frontZ =
      front.querySelector<HTMLElement>('.collage-editable__visual')?.style.zIndex ?? '';
    expect(Number(backZ)).toBeGreaterThan(Number(frontZ || '0'));
    expect(back.style.zIndex).toBe('');
  });

  it('does not rotate on wheel', () => {
    const collage = document.createElement('div');
    collage.className = 'collage';
    const item = makePassthroughItem('estrela');
    collage.appendChild(item);
    document.body.appendChild(collage);

    initCollageEditable(document, { mode: 'play' });

    const before = Number(item.dataset.rotation ?? '0');
    item.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: 120 }));

    expect(Number(item.dataset.rotation)).toBe(before);
  });

  it('saves layout on pointerup, not on every pointermove', () => {
    const { items } = mountPlayCollage();
    const item = items[0];
    const handle = itemChrome<HTMLElement>(item, '[data-collage-drag-handle]');
    if (!handle) {
      throw new Error('missing drag handle');
    }

    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    const dispose = initCollageEditable(document, {
      mode: 'play',
      persistKey: COLAGENS_STORAGE_KEY,
    });
    pressEditToggle(item);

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
    const handle = itemChrome<HTMLElement>(first.items[0], '[data-collage-drag-handle]');
    if (!handle) {
      throw new Error('missing drag handle');
    }

    const dispose = initCollageEditable(document, {
      mode: 'play',
      persistKey: COLAGENS_STORAGE_KEY,
    });
    pressEditToggle(first.items[0]);
    pointerDown(handle);
    pointerMove();
    pointerUp();
    const left = first.items[0].style.left;
    const top = first.items[0].style.top;
    const z =
      first.items[0].querySelector<HTMLElement>('.collage-editable__visual')?.style.zIndex ?? '';
    dispose();
    document.body.innerHTML = '';

    const second = mountPlayCollage(['flor-suave', 'polaroid']);
    initCollageEditable(document, { mode: 'play', persistKey: COLAGENS_STORAGE_KEY });

    expect(second.items[0].style.left).toBe(left);
    expect(second.items[0].style.top).toBe(top);
    expect(
      second.items[0].querySelector<HTMLElement>('.collage-editable__visual')?.style.zIndex
    ).toBe(z);
    expect(collageItems(second.collage).at(-1)).toBe(second.items[0]);
  });

  it('reset restores the CSS layout and clears saved state', () => {
    const { collage, items } = mountPlayCollage(['flor-suave', 'polaroid']);
    const flor = items[0];
    const handle = itemChrome<HTMLElement>(flor, '[data-collage-drag-handle]');
    if (!handle) {
      throw new Error('missing drag handle');
    }

    initCollageEditable(document, { mode: 'play', persistKey: COLAGENS_STORAGE_KEY });
    pressEditToggle(flor);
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
    expect(flor.querySelector<HTMLElement>('.collage-editable__visual')?.style.zIndex).toBe('');
    expect(collageItems(collage)[0]).toBe(flor);
  });

  it('does not write gabi:colagens without persistKey', () => {
    const { items } = mountPlayCollage();
    const handle = itemChrome<HTMLElement>(items[0], '[data-collage-drag-handle]');
    if (!handle) {
      throw new Error('missing drag handle');
    }

    initCollageEditable(document, { mode: 'play' });
    pressEditToggle(items[0]);
    pointerDown(handle);
    pointerMove();
    pointerUp();
    expect(localStorage.getItem(COLAGENS_STORAGE_KEY)).toBeNull();
  });

  it('mounts play chrome on home stage; HUD gated by per-item Edit toggle', () => {
    const home = document.createElement('div');
    home.id = 'home-container';
    home.dataset.debugActive = 'true';
    const stage = document.createElement('div');
    stage.className = 'collage';
    stage.id = 'home-collage-stage';
    stage.dataset.homeCollageStage = '';
    const item = makePassthroughItem('main');
    stage.appendChild(item);
    home.appendChild(stage);
    document.body.appendChild(home);

    initCollageEditable(stage, { mode: 'play' });

    const editToggle = itemChrome<HTMLButtonElement>(item, '[data-collage-edit-toggle]');
    expect(editToggle).toBeTruthy();
    expect(editToggle?.textContent).toBe('Editar');
    expect(editToggle?.getAttribute('aria-pressed')).toBe('false');
    expect(item.dataset.collageEditing).toBeUndefined();
    expect(itemChrome(item, '[data-collage-play-hud]')).toBeTruthy();
    expect(itemChrome(item, '[data-collage-position-hud]')).toBeTruthy();
    expect(itemChrome(item, '[data-collage-play-save]')).toBeTruthy();
    expect(itemChrome(item, '[data-collage-play-save]')?.textContent).toBe('Salvar');
    const inspector = itemInspector(item);
    expect(inspector).toBeTruthy();
    expect(inspector?.parentElement).toBe(stage);
    expect(inspector ? item.contains(inspector) : true).toBe(false);
    expect(inspector?.querySelector('[data-collage-inspector-group="position"]')).toBeTruthy();
    expect(inspector?.querySelector('[data-collage-inspector-group="transform"]')).toBeTruthy();
    expect(inspector?.querySelector('[data-collage-inspector-group="stack"]')).toBeTruthy();
    expect(inspector?.contains(editToggle)).toBe(true);

    editToggle?.click();
    expect(editToggle?.getAttribute('aria-pressed')).toBe('true');
    expect(item.dataset.collageEditing).toBe('true');
    expect(inspector?.dataset.collageEditing).toBe('true');

    editToggle?.click();
    expect(editToggle?.getAttribute('aria-pressed')).toBe('false');
    expect(item.dataset.collageEditing).toBeUndefined();
    expect(inspector?.dataset.collageEditing).toBeUndefined();
  });

  it('parks the inspector to the left when the piece sits on the right edge of the stage', () => {
    const collage = document.createElement('div');
    collage.className = 'collage';
    const item = makePassthroughItem('star-right-gif');
    collage.appendChild(item);
    document.body.appendChild(collage);

    initCollageEditable(collage, { mode: 'play' });
    const inspector = itemInspector(item);
    if (!inspector) {
      throw new Error('missing inspector');
    }

    mockRect(item, { left: 360, top: 40, width: 32, height: 32 });
    mockRect(collage, { left: 0, top: 0, width: 400, height: 400 });
    mockRect(inspector, { left: 0, top: 0, width: 176, height: 200 });

    placeCollageInspector(item, collage);
    expect(inspector.parentElement).toBe(collage);
    expect(Number.parseFloat(inspector.style.left)).toBe(176);
    expect(Number.parseFloat(inspector.style.top)).toBe(40);
  });

  it('keeps play HUD inactive until Edit toggle is pressed in edit mode', () => {
    const { items } = mountPlayCollage(['flor-suave']);
    const item = items[0];

    initCollageEditable(document, { mode: 'play' });

    expect(item.dataset.collageEditing).toBeUndefined();

    const editToggle = itemChrome<HTMLButtonElement>(item, '[data-collage-edit-toggle]');
    if (!editToggle) {
      throw new Error('missing edit toggle');
    }

    editToggle.click();
    expect(item.dataset.collageEditing).toBe('true');
  });

  it('clearCollageEditingState resets all item toggles', () => {
    const { collage, items } = mountPlayCollage(['a', 'b']);

    initCollageEditable(collage, { mode: 'play' });

    for (const item of items) {
      const toggle = itemChrome<HTMLButtonElement>(item, '[data-collage-edit-toggle]');
      toggle?.click();
      expect(item.dataset.collageEditing).toBe('true');
    }

    clearCollageEditingState(collage);

    for (const item of items) {
      expect(item.dataset.collageEditing).toBeUndefined();
      const toggle = itemChrome<HTMLButtonElement>(item, '[data-collage-edit-toggle]');
      expect(toggle?.getAttribute('aria-pressed')).toBe('false');
    }
  });

  it('turning Home debug off clears per-item editing via observer', async () => {
    const home = document.createElement('div');
    home.id = 'home-container';
    home.setAttribute('data-debug-active', 'true');
    const stage = document.createElement('div');
    stage.className = 'collage';
    stage.id = 'home-collage-stage';
    stage.dataset.homeCollageStage = '';
    const item = makePassthroughItem('main');
    stage.appendChild(item);
    home.appendChild(stage);
    document.body.appendChild(home);

    initCollageEditable(stage, { mode: 'play' });

    const editToggle = itemChrome<HTMLButtonElement>(item, '[data-collage-edit-toggle]');
    editToggle?.click();
    expect(item.dataset.collageEditing).toBe('true');

    home.setAttribute('data-debug-active', 'false');
    await new Promise<void>((resolve) => queueMicrotask(resolve));

    expect(item.dataset.collageEditing).toBeUndefined();
    expect(editToggle?.getAttribute('aria-pressed')).toBe('false');
  });

  it('edit toggle click does not start drag', () => {
    const { collage, items } = mountPlayCollage(['flor-suave']);
    const item = items[0];

    initCollageEditable(collage, { mode: 'play' });

    const editToggle = itemChrome<HTMLButtonElement>(item, '[data-collage-edit-toggle]');
    if (!editToggle) {
      throw new Error('missing edit toggle');
    }

    const handle = itemChrome<HTMLElement>(item, '[data-collage-drag-handle]');
    if (!handle) {
      throw new Error('missing drag handle');
    }

    const dragStarted = vi.fn();
    handle.addEventListener('pointerdown', dragStarted);

    editToggle.dispatchEvent(
      new PointerEvent('pointerdown', {
        bubbles: true,
        cancelable: true,
        button: 0,
        pointerId: 1,
      })
    );
    editToggle.click();

    expect(dragStarted).not.toHaveBeenCalled();
    expect(item.dataset.collageEditing).toBe('true');
  });

  it('mounts titled HUD groups in play mode', () => {
    const collage = document.createElement('div');
    collage.className = 'collage';
    const item = makePassthroughItem('main');
    collage.appendChild(item);
    document.body.appendChild(collage);

    initCollageEditable(collage, { mode: 'play' });

    const labels = [
      ...(itemInspector(item)?.querySelectorAll('[data-collage-hud-label]') ?? []),
    ].map((el) => el.textContent);
    expect(labels).toEqual(['Drag', 'X', 'Y', 'Rotação', 'Escala', 'Z-index']);
  });

  it('mounts drag handle as first group inside position HUD', () => {
    const { collage, items } = mountPlayCollage(['main']);
    const item = items[0];

    initCollageEditable(collage, { mode: 'play' });

    const positionHud = itemChrome<HTMLElement>(item, '[data-collage-position-hud]');
    const dragGroup = itemChrome<HTMLElement>(item, '[data-collage-drag-hud]');
    const handle = itemChrome<HTMLElement>(item, '[data-collage-drag-handle]');

    expect(positionHud).toBeTruthy();
    expect(dragGroup).toBeTruthy();
    expect(handle).toBeTruthy();
    expect(dragGroup?.parentElement).toBe(positionHud);
    expect(positionHud?.firstElementChild).toBe(dragGroup);
    expect(handle?.parentElement).toBe(dragGroup);
  });

  it('mounts position HUD and syncs x/y while dragging', () => {
    const { collage, items } = mountPlayCollage(['main']);
    const item = items[0];

    initCollageEditable(collage, { mode: 'play' });
    pressEditToggle(item);

    expect(itemChrome(item, '[data-collage-position-hud]')).toBeTruthy();
    expect(itemChrome(item, '[data-collage-x-chrome]')).toBeTruthy();
    expect(itemChrome(item, '[data-collage-y-chrome]')).toBeTruthy();
    expect(itemChrome(item, '[data-collage-x-inc]')).toBeTruthy();
    expect(itemChrome(item, '[data-collage-y-inc]')).toBeTruthy();
    const xInput = itemChrome<HTMLInputElement>(item, '[data-collage-x-input]');
    const yInput = itemChrome<HTMLInputElement>(item, '[data-collage-y-input]');
    if (!xInput || !yInput) {
      throw new Error('missing position inputs');
    }

    expect(xInput.value).toBe('80');
    expect(yInput.value).toBe('60');

    const handle = itemChrome<HTMLElement>(item, '[data-collage-drag-handle]');
    if (!handle) {
      throw new Error('missing drag handle');
    }

    pointerDown(handle, { clientX: 40, clientY: 40 });
    pointerMove({ clientX: 90, clientY: 100 });

    expect(xInput.value).toBe('130');
    expect(yInput.value).toBe('120');
    expect(item.style.left).toBe('130px');
    expect(item.style.top).toBe('120px');
  });

  it('does not drag when global edit mode is off', () => {
    const collage = document.createElement('div');
    collage.className = 'collage';
    mockRect(collage, { left: 0, top: 0, width: 800, height: 600 });
    const item = makePassthroughItem('main');
    mockRect(item, { left: 80, top: 60, width: 120, height: 120 });
    collage.appendChild(item);
    document.body.appendChild(collage);

    initCollageEditable(collage, { mode: 'play' });
    pressEditToggle(item);

    const handle = itemChrome<HTMLElement>(item, '[data-collage-drag-handle]');
    if (!handle) {
      throw new Error('missing drag handle');
    }

    pointerDown(handle, { clientX: 40, clientY: 40 });
    pointerMove({ clientX: 90, clientY: 100 });

    expect(item.style.left).toBe('');
    expect(item.style.top).toBe('');
    expect(readCollageItemParams(item, collage).x).toBe(80);
    expect(readCollageItemParams(item, collage).y).toBe(60);
  });

  it('does not drag on Home when debug is off even if Editar was pressed', () => {
    const home = document.createElement('div');
    home.id = 'home-container';
    home.setAttribute('data-debug-active', 'false');
    const stage = document.createElement('div');
    stage.className = 'collage';
    stage.id = 'home-collage-stage';
    stage.dataset.homeCollageStage = '';
    mockRect(stage, { left: 0, top: 0, width: 800, height: 600 });
    const item = makePassthroughItem('main');
    mockRect(item, { left: 80, top: 60, width: 120, height: 120 });
    stage.appendChild(item);
    home.appendChild(stage);
    document.body.appendChild(home);

    initCollageEditable(stage, { mode: 'play' });
    item.dataset.collageEditing = 'true';

    const handle = itemChrome<HTMLElement>(item, '[data-collage-drag-handle]');
    if (!handle) {
      throw new Error('missing drag handle');
    }

    pointerDown(handle, { clientX: 40, clientY: 40 });
    pointerMove({ clientX: 90, clientY: 100 });

    expect(item.style.left).toBe('');
    expect(item.style.top).toBe('');
  });

  it('does not drag when pointerdown is on the artwork visual', () => {
    const { collage, items } = mountPlayCollage(['flor-suave']);
    const item = items[0];

    initCollageEditable(collage, { mode: 'play' });
    pressEditToggle(item);

    const visual = item.querySelector<HTMLElement>('.collage-editable__visual');
    if (!visual) {
      throw new Error('missing visual');
    }

    pointerDown(visual, { clientX: 40, clientY: 40 });
    pointerMove({ clientX: 90, clientY: 100 });

    expect(item.style.left).toBe('');
    expect(item.style.top).toBe('');
    expect(readCollageItemParams(item, collage).x).toBe(80);
    expect(readCollageItemParams(item, collage).y).toBe(60);
  });

  it('does not drag in global edit mode until Editar is pressed', () => {
    const { collage, items } = mountPlayCollage(['flor-suave']);
    const item = items[0];

    initCollageEditable(collage, { mode: 'play' });

    const handle = itemChrome<HTMLElement>(item, '[data-collage-drag-handle]');
    if (!handle) {
      throw new Error('missing drag handle');
    }

    pointerDown(handle, { clientX: 40, clientY: 40 });
    pointerMove({ clientX: 90, clientY: 100 });

    expect(item.style.left).toBe('');
    expect(item.style.top).toBe('');
    expect(readCollageItemParams(item, collage).x).toBe(80);
    expect(readCollageItemParams(item, collage).y).toBe(60);
  });

  it('does not rotate via handle until Editar is pressed', () => {
    const { collage, items } = mountPlayCollage(['flor']);
    const item = items[0];
    mockRect(item, { left: 80, top: 60, width: 120, height: 120 });
    const visual = item.querySelector<HTMLElement>('.collage-editable__visual');
    if (visual) {
      mockRect(visual, { left: 80, top: 60, width: 120, height: 120 });
    }

    initCollageEditable(collage, { mode: 'play' });

    const handle = itemChrome<HTMLButtonElement>(item, '[data-collage-rotate-handle]');
    if (!handle) {
      throw new Error('missing rotation handle');
    }

    pointerDown(handle, { clientX: 140, clientY: 60 });
    pointerMove({ clientX: 80, clientY: 120 });
    pointerUp({ clientX: 80, clientY: 120 });

    expect(Number(item.dataset.rotation)).toBe(0);
  });

  it('commits position via play inputs on blur', () => {
    const collage = document.createElement('div');
    collage.className = 'collage';
    mockRect(collage, { left: 0, top: 0, width: 800, height: 600 });
    const item = makePassthroughItem('main');
    mockRect(item, { left: 80, top: 60, width: 120, height: 120 });
    collage.appendChild(item);
    document.body.appendChild(collage);

    initCollageEditable(collage, { mode: 'play' });

    const xInput = itemChrome<HTMLInputElement>(item, '[data-collage-x-input]');
    const yInput = itemChrome<HTMLInputElement>(item, '[data-collage-y-input]');
    if (!xInput || !yInput) {
      throw new Error('missing position inputs');
    }

    xInput.value = '200';
    yInput.value = '150';
    yInput.dispatchEvent(new FocusEvent('blur', { bubbles: true }));

    expect(item.style.left).toBe('200px');
    expect(item.style.top).toBe('150px');
    expect(readCollageItemParams(item, collage).x).toBe(200);
    expect(readCollageItemParams(item, collage).y).toBe(150);
  });

  it('steps position via HUD +/- buttons in 1px increments', () => {
    const collage = document.createElement('div');
    collage.className = 'collage';
    mockRect(collage, { left: 0, top: 0, width: 800, height: 600 });
    const item = makePassthroughItem('main');
    mockRect(item, { left: 80, top: 60, width: 120, height: 120 });
    collage.appendChild(item);
    document.body.appendChild(collage);

    initCollageEditable(collage, { mode: 'play' });

    const xInput = itemChrome<HTMLInputElement>(item, '[data-collage-x-input]');
    const yInput = itemChrome<HTMLInputElement>(item, '[data-collage-y-input]');
    const xInc = itemChrome<HTMLButtonElement>(item, '[data-collage-x-inc]');
    const xDec = itemChrome<HTMLButtonElement>(item, '[data-collage-x-dec]');
    const yInc = itemChrome<HTMLButtonElement>(item, '[data-collage-y-inc]');
    const yDec = itemChrome<HTMLButtonElement>(item, '[data-collage-y-dec]');
    if (!xInput || !yInput || !xInc || !xDec || !yInc || !yDec) {
      throw new Error('missing position chrome');
    }

    xInc.click();
    expect(xInput.value).toBe('81');
    expect(item.style.left).toBe('81px');
    expect(readCollageItemParams(item, collage).x).toBe(81);

    yInc.click();
    expect(yInput.value).toBe('61');
    expect(item.style.top).toBe('61px');
    expect(readCollageItemParams(item, collage).y).toBe(61);

    xDec.click();
    expect(xInput.value).toBe('80');
    expect(item.style.left).toBe('80px');

    yDec.click();
    expect(yInput.value).toBe('60');
    expect(item.style.top).toBe('60px');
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
    expect(itemChrome(piece, '[data-collage-rotate-handle]')).toBeTruthy();
    expect(nav.classList.contains('collage-editable--interactive')).toBe(false);
    expect(nav.dataset.collageEditorBound).toBeUndefined();
    expect(nav.querySelector('[data-collage-controls]')).toBeNull();
  });

  it('mounts z-index chrome in play mode', () => {
    const collage = document.createElement('div');
    collage.className = 'collage';
    const item = makePassthroughItem('main');
    collage.appendChild(item);
    document.body.appendChild(collage);

    initCollageEditable(collage, { mode: 'play' });

    expect(itemChrome(item, '[data-collage-z-chrome]')).toBeTruthy();
    expect(itemChrome(item, '[data-collage-z-input]')).toBeTruthy();
  });

  it('changes z-index via HUD inc and includes it in dump params', () => {
    const collage = document.createElement('div');
    collage.className = 'collage';
    const back = makePassthroughItem('back');
    const front = makePassthroughItem('front');
    collage.append(back, front);
    document.body.appendChild(collage);

    initCollageEditable(collage, { mode: 'play' });

    const inc = itemChrome<HTMLButtonElement>(front, '[data-collage-z-inc]');
    if (!inc) {
      throw new Error('missing z-index inc');
    }

    const startZ = readCollageItemZ(front);
    inc.click();
    expect(readCollageItemZ(front)).toBe(startZ + 1);
    const frontVisual = front.querySelector<HTMLElement>('.collage-editable__visual');
    expect(frontVisual?.style.zIndex).toBe(String(startZ + 1));
    expect(front.style.zIndex).toBe('');

    const params = readCollageItemParams(front, collage);
    expect(params.z).toBe(startZ + 1);
  });

  it('applyCollageItemZIndex reorders DOM by stack layer', () => {
    const collage = document.createElement('div');
    collage.className = 'collage';
    const low = makePassthroughItem('low');
    const high = makePassthroughItem('high');
    collage.append(high, low);
    document.body.appendChild(collage);

    applyCollageItemZIndex(low, collage, 50);
    applyCollageItemZIndex(high, collage, 10);

    expect(collage.lastElementChild).toBe(low);
  });

  it('saves and restores Home layout with merge by id', () => {
    localStorage.setItem(
      HOME_COLLAGE_STORAGE_KEY,
      JSON.stringify({
        v: 1,
        items: {
          g: { id: 'g', x: 99, y: 88, scale: 0.5, rotation: 3, z: 14 },
        },
      })
    );

    const stage = document.createElement('div');
    stage.className = 'collage';
    stage.id = 'home-collage-stage';
    const main = makePassthroughItem('main');
    stage.appendChild(main);
    document.body.appendChild(stage);

    initCollageEditable(stage, { mode: 'play' });
    applyCollageItemZIndex(main, stage, 30);
    saveHomeCollageLayout(stage);

    const stored = JSON.parse(localStorage.getItem(HOME_COLLAGE_STORAGE_KEY) ?? '{}') as {
      items: Record<string, { id: string; z?: number }>;
    };
    expect(stored.items.g?.z).toBe(14);
    expect(stored.items.main?.z).toBe(30);

    const mainVisual = main.querySelector<HTMLElement>('.collage-editable__visual');
    if (mainVisual) {
      mainVisual.style.zIndex = '5';
    }
    expect(loadHomeCollageLayout(stage)).toBe(true);
    expect(readCollageItemZ(main)).toBe(30);
    expect(main.style.zIndex).toBe('');

    localStorage.removeItem(HOME_COLLAGE_STORAGE_KEY);
  });

  it('saveHomeCollageItem merges one id and leaves others in storage', () => {
    localStorage.setItem(
      HOME_COLLAGE_STORAGE_KEY,
      JSON.stringify({
        v: 1,
        items: {
          g: { id: 'g', x: 99, y: 88, scale: 0.5, rotation: 3, z: 14 },
          polaroid: { id: 'polaroid', x: 30, y: 40, rotation: -3, z: 12 },
        },
      })
    );

    const stage = document.createElement('div');
    stage.className = 'collage';
    stage.id = 'home-collage-stage';
    stage.dataset.homeCollageStage = '';
    const main = makePassthroughItem('main');
    stage.appendChild(main);
    document.body.appendChild(stage);

    initCollageEditable(stage, { mode: 'play' });
    applyCollageItemZIndex(main, stage, 30);
    saveHomeCollageItem(stage, 'main');

    const stored = JSON.parse(localStorage.getItem(HOME_COLLAGE_STORAGE_KEY) ?? '{}') as {
      items: Record<string, { id: string; x?: number; y?: number; z?: number; rotation?: number }>;
    };
    expect(stored.items.g).toEqual({
      id: 'g',
      x: 99,
      y: 88,
      scale: 0.5,
      rotation: 3,
      z: 14,
    });
    expect(stored.items.polaroid).toEqual({
      id: 'polaroid',
      x: 30,
      y: 40,
      rotation: -3,
      z: 12,
    });
    expect(stored.items.main?.z).toBe(30);

    localStorage.removeItem(HOME_COLLAGE_STORAGE_KEY);
  });

  it('play save button on Home persists only that item via click', () => {
    localStorage.setItem(
      HOME_COLLAGE_STORAGE_KEY,
      JSON.stringify({
        v: 1,
        items: {
          g: { id: 'g', x: 99, y: 88, z: 14 },
        },
      })
    );

    const home = document.createElement('div');
    home.id = 'home-container';
    home.dataset.debugActive = 'true';
    const stage = document.createElement('div');
    stage.className = 'collage';
    stage.id = 'home-collage-stage';
    stage.dataset.homeCollageStage = '';
    const main = makePassthroughItem('main');
    stage.appendChild(main);
    home.appendChild(stage);
    document.body.appendChild(home);

    initCollageEditable(stage, { mode: 'play' });
    applyCollageItemZIndex(main, stage, 25);
    pressEditToggle(main);

    const saveBtn = itemChrome<HTMLButtonElement>(main, '[data-collage-play-save]');
    if (!saveBtn) {
      throw new Error('missing play save button');
    }
    saveBtn.click();

    const stored = JSON.parse(localStorage.getItem(HOME_COLLAGE_STORAGE_KEY) ?? '{}') as {
      items: Record<string, { id: string; z?: number }>;
    };
    expect(stored.items.g?.z).toBe(14);
    expect(stored.items.main?.z).toBe(25);

    localStorage.removeItem(HOME_COLLAGE_STORAGE_KEY);
  });

  it('loads build-time Home defaults when localStorage is empty', () => {
    localStorage.removeItem(HOME_COLLAGE_STORAGE_KEY);

    const stage = document.createElement('div');
    stage.className = 'collage';
    stage.id = 'home-collage-stage';
    const main = makePassthroughItem('main');
    stage.appendChild(main);
    document.body.appendChild(stage);

    initCollageEditable(stage, { mode: 'play' });
    expect(loadHomeCollageLayout(stage)).toBe(true);
    expect(main.style.left).toBe('535.19px');
    expect(main.style.top).toBe('30.89px');
    expect(readCollageItemParams(main, stage).scale).toBe(1);
    // 5,25° do Figma; o dump arredonda a rotação a uma casa.
    expect(readCollageItemParams(main, stage).rotation).toBe(5.3);
    expect(main.dataset.rotation).toBe('5.25');
    expect(readCollageItemZ(main)).toBe(50);
  });

  it('does not mount play save button on a non-home stage with persistKey', () => {
    const { items } = mountPlayCollage(['flor-suave']);
    initCollageEditable(document, { mode: 'play', persistKey: COLAGENS_STORAGE_KEY });
    expect(itemChrome(items[0], '[data-collage-play-save]')).toBeNull();
  });
});
