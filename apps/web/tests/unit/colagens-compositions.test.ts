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

  it('drags from the visual and bakes left/top as % of the stage (#35)', () => {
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

    // 140px e 120px num palco de 800×600: a peça acompanha o palco no resize.
    expect(flor.style.left).toBe('17.5%');
    expect(flor.style.top).toBe('20%');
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

  it('o pointerdown do slider sobe a peça sem tirá-la do lugar no DOM (#271)', () => {
    const { board, items } = mountBoard(['flor-suave', 'polaroid']);
    const slider = items[0]?.querySelector<HTMLInputElement>('[data-colagens-scale]');
    if (!slider) {
      throw new Error('missing scale slider');
    }

    initColagensCompositions(document);
    pointerDown(slider);

    // Reinserir no DOM no meio do gesto cancela o range no navegador.
    expect(board.firstElementChild).toBe(items[0]);
    expect(Number.parseInt(items[0].style.zIndex, 10)).toBeGreaterThan(20);
    expect(Number.parseInt(items[0].style.zIndex, 10)).toBe(
      Number.parseInt(board.dataset.colagensStackTop ?? '', 10)
    );
  });

  describe('grid das janelas (#273)', () => {
    /** Folha à direita da peça: x 300→500 num palco de 800×600. */
    function mountSheet() {
      const sheet = document.createElement('div');
      mockRect(sheet, { left: 300, top: 0, width: 200, height: 600 });
      document.body.appendChild(sheet);
      return sheet;
    }

    function setup() {
      const { board, items } = mountBoard();
      const [flor] = items;
      flor.style.left = '10%';
      flor.style.top = '10%';
      const visual = flor.querySelector<HTMLElement>('[data-colagens-visual]');
      if (!visual) {
        throw new Error('missing visual');
      }
      const sheet = mountSheet();
      const onEdit = vi.fn();
      const options = { dropTarget: () => sheet, onEdit };
      return { board, flor, visual, onEdit, options };
    }

    it('largada com o centro na folha, a peça fica solta e ganha os controles', () => {
      const { flor, visual, onEdit, options } = setup();
      initColagensCompositions(document, COLAGENS_STORAGE_KEY, options);

      pointerDown(visual, { clientX: 100, clientY: 80 });
      // Agarrar não é começar: o título só some quando a peça fica na folha.
      expect(onEdit).not.toHaveBeenCalled();
      pointerMove({ clientX: 360, clientY: 120 });
      // Centro do desenho em (400, 160): dentro da folha.
      mockRect(visual, { left: 340, top: 100, width: 120, height: 120 });
      pointerUp({ clientX: 360, clientY: 120 });

      expect(flor.dataset.loose).toBe('true');
      expect(onEdit).toHaveBeenCalledTimes(1);
      expect(flor.style.left).toBe('42.5%');
      const stored = JSON.parse(String(localStorage.getItem(COLAGENS_STORAGE_KEY))) as {
        pieces: Array<{ moved: boolean }>;
      };
      expect(stored.pieces[0]?.moved).toBe(true);
    });

    it('avisa a peça em uso ao ser agarrada e ao voltar solta do arranjo salvo (#696)', () => {
      const { flor, visual, options } = setup();
      const onUse = vi.fn();
      const unbind = initColagensCompositions(document, COLAGENS_STORAGE_KEY, {
        ...options,
        onUse,
      });
      // Na bandeja, sem ninguém mexer, ela não está em uso.
      expect(onUse).not.toHaveBeenCalled();
      pointerDown(visual, { clientX: 100, clientY: 80 });
      expect(onUse).toHaveBeenCalledWith(flor);
      mockRect(visual, { left: 340, top: 100, width: 120, height: 120 });
      pointerUp({ clientX: 360, clientY: 120 });

      unbind();
      onUse.mockClear();
      initColagensCompositions(document, COLAGENS_STORAGE_KEY, { ...options, onUse });
      expect(onUse).toHaveBeenCalledWith(flor);
    });

    it('largada fora da folha, a peça volta para a sua célula, sem a escala que ganhou na folha', () => {
      const { flor, visual, onEdit, options } = setup();
      const slider = flor.querySelector<HTMLInputElement>('[data-colagens-scale]');
      if (!slider) {
        throw new Error('missing slider');
      }
      initColagensCompositions(document, COLAGENS_STORAGE_KEY, options);

      // Primeiro na folha, onde ganha escala.
      pointerDown(visual, { clientX: 100, clientY: 80 });
      mockRect(visual, { left: 340, top: 100, width: 120, height: 120 });
      pointerUp({ clientX: 360, clientY: 120 });
      slider.value = '1.8';
      slider.dispatchEvent(new Event('change', { bubbles: true }));
      expect(Number(flor.dataset.scale)).toBe(1.8);
      onEdit.mockClear();

      // Depois, largada fora da folha (centro em (240, 360)).
      pointerDown(visual, { clientX: 400, clientY: 160 });
      pointerMove({ clientX: 200, clientY: 300 });
      mockRect(visual, { left: 180, top: 300, width: 120, height: 120 });
      pointerUp({ clientX: 200, clientY: 300 });

      expect(flor.dataset.loose).toBeUndefined();
      expect(flor.style.left).toBe('10%');
      expect(flor.style.top).toBe('10%');
      expect(Number(flor.dataset.scale)).toBe(1);
      expect(Number(flor.dataset.rotation)).toBe(-12);
      expect(onEdit).not.toHaveBeenCalled();
      const stored = JSON.parse(String(localStorage.getItem(COLAGENS_STORAGE_KEY))) as {
        pieces: Array<{ moved: boolean; scale?: number }>;
      };
      expect(stored.pieces[0]?.moved).toBe(false);
      expect(stored.pieces[0]?.scale).toBe(1);
    });

    it('ao restaurar o salvo, a peça fora da folha volta ao grid e a da folha avisa que a colagem começou', () => {
      const { flor, visual, onEdit, options } = setup();
      const save = (x: number) =>
        localStorage.setItem(
          COLAGENS_STORAGE_KEY,
          JSON.stringify({
            v: 1,
            w: 800,
            h: 600,
            stackTop: 30,
            pieces: [{ id: 'flor-suave', x, y: 100, rotation: 8, scale: 1.2, moved: true }],
          })
        );

      // Arranjo antigo, solto numa janela: volta para a célula.
      save(40);
      mockRect(visual, { left: 40, top: 100, width: 120, height: 120 });
      const unbind = initColagensCompositions(document, COLAGENS_STORAGE_KEY, options);
      expect(flor.dataset.loose).toBeUndefined();
      expect(flor.style.left).toBe('10%');
      expect(onEdit).not.toHaveBeenCalled();
      unbind();

      // Na folha: fica solta, com o giro salvo, e o título some.
      save(340);
      mockRect(visual, { left: 340, top: 100, width: 120, height: 120 });
      initColagensCompositions(document, COLAGENS_STORAGE_KEY, options);
      expect(flor.dataset.loose).toBe('true');
      expect(Number(flor.dataset.rotation)).toBe(8);
      expect(onEdit).toHaveBeenCalled();
    });

    it('o recomeçar devolve a peça solta ao grid', () => {
      const { board, flor, visual, options } = setup();
      initColagensCompositions(document, COLAGENS_STORAGE_KEY, options);
      pointerDown(visual, { clientX: 100, clientY: 80 });
      mockRect(visual, { left: 340, top: 100, width: 120, height: 120 });
      pointerUp({ clientX: 360, clientY: 120 });
      expect(flor.dataset.loose).toBe('true');

      resetColagensCompositions(board, COLAGENS_STORAGE_KEY);
      expect(flor.dataset.loose).toBeUndefined();
      expect(flor.style.left).toBe('10%');
    });
  });
});

describe('roda do mouse sobre a peça (#509)', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    localStorage.clear();
    vi.useRealTimers();
  });

  function wheel(target: Element, init: WheelEventInit) {
    const event = new WheelEvent('wheel', { bubbles: true, cancelable: true, ...init });
    target.dispatchEvent(event);
    return event;
  }

  function loosePiece() {
    const { items } = mountBoard();
    const [flor] = items;
    const visual = flor.querySelector('[data-colagens-visual]') as HTMLElement;
    initColagensCompositions(document, COLAGENS_STORAGE_KEY);
    pointerDown(visual, { clientX: 100, clientY: 80 });
    pointerUp({ clientX: 120, clientY: 100 });
    expect(flor.dataset.loose).toBe('true');
    return { flor, visual };
  }

  it('a roda gira a peça solta: para baixo, horário; e a página não rola', () => {
    const { flor, visual } = loosePiece();
    const before = Number(flor.dataset.rotation);
    const event = wheel(visual, { deltaY: 100 });
    expect(event.defaultPrevented).toBe(true);
    expect(Number(flor.dataset.rotation)).toBeCloseTo(before + 15, 1);
    wheel(visual, { deltaY: -200 });
    expect(Number(flor.dataset.rotation)).toBeCloseTo(before - 15, 1);
  });

  it('Shift + roda (chegando em deltaX) e Ctrl + roda mudam o tamanho, e o slider acompanha', () => {
    const { flor, visual } = loosePiece();
    const slider = flor.querySelector('[data-colagens-scale]') as HTMLInputElement;
    wheel(visual, { deltaX: -100, deltaY: 0, shiftKey: true });
    expect(Number(flor.dataset.scale)).toBeCloseTo(1.1, 2);
    expect(slider.value).toBe('1.1');
    const zoom = wheel(visual, { deltaY: 100, ctrlKey: true });
    expect(zoom.defaultPrevented).toBe(true);
    expect(Number(flor.dataset.scale)).toBeCloseTo(1, 2);
    for (let i = 0; i < 40; i += 1) {
      wheel(visual, { deltaY: -100, shiftKey: true });
    }
    expect(Number(flor.dataset.scale)).toBe(COLAGENS_SCALE_MAX);
  });

  it('deltas pequenos do trackpad se somam em vez de sumir no arredondamento', () => {
    const { flor, visual } = loosePiece();
    const before = Number(flor.dataset.rotation);
    for (let i = 0; i < 50; i += 1) {
      wheel(visual, { deltaY: 0.4 });
      wheel(visual, { deltaY: -0.2, ctrlKey: true });
    }
    expect(Number(flor.dataset.rotation)).toBeCloseTo(before + 3, 1);
    expect(Number(flor.dataset.scale)).toBeCloseTo(1.1 ** 0.1, 2);
  });

  it('no grid das janelas a roda não faz nada (#273)', () => {
    const { items } = mountBoard();
    const [flor] = items;
    const visual = flor.querySelector('[data-colagens-visual]') as HTMLElement;
    initColagensCompositions(document, COLAGENS_STORAGE_KEY);
    const before = flor.dataset.rotation;
    const event = wheel(visual, { deltaY: 100 });
    expect(event.defaultPrevented).toBe(false);
    expect(flor.dataset.rotation).toBe(before);
  });

  it('com a peça segura, a roda gira sem soltá-la, e o hold acompanha o arraste', () => {
    const { items } = mountBoard();
    const [flor] = items;
    const visual = flor.querySelector('[data-colagens-visual]') as HTMLElement;
    const hold = { start: vi.fn(), move: vi.fn(), end: vi.fn() };
    initColagensCompositions(document, COLAGENS_STORAGE_KEY, { hold });
    pointerDown(visual, { clientX: 100, clientY: 80 });
    expect(hold.start).toHaveBeenCalledTimes(1);
    const before = Number(flor.dataset.rotation);
    wheel(visual, { deltaY: 100 });
    expect(flor.classList.contains('is-dragging')).toBe(true);
    expect(Number(flor.dataset.rotation)).toBeCloseTo(before + 15, 1);
    pointerMove({ clientX: 130, clientY: 110 });
    expect(hold.move).toHaveBeenCalled();
    expect(hold.end).not.toHaveBeenCalled();
    pointerUp({ clientX: 130, clientY: 110 });
    expect(hold.end).toHaveBeenCalled();
    expect(flor.classList.contains('is-dragging')).toBe(false);
  });

  it('com a peça segura, Shift + roda muda o tamanho sem soltar nem tirar a peça do lugar', () => {
    const { items } = mountBoard();
    const [flor] = items;
    const visual = flor.querySelector('[data-colagens-visual]') as HTMLElement;
    initColagensCompositions(document, COLAGENS_STORAGE_KEY);
    pointerDown(visual, { clientX: 100, clientY: 80 });
    pointerMove({ clientX: 130, clientY: 110 });
    const at = { left: flor.style.left, top: flor.style.top };
    wheel(visual, { deltaY: -100, shiftKey: true });
    expect(Number(flor.dataset.scale)).toBeCloseTo(1.1, 2);
    expect({ left: flor.style.left, top: flor.style.top }).toEqual(at);
    expect(flor.classList.contains('is-dragging')).toBe(true);
    pointerUp({ clientX: 130, clientY: 110 });
  });

  it('um delta enorme (evento sintético) não trava a aba e o giro fica em -180..180', () => {
    const { flor, visual } = loosePiece();
    wheel(visual, { deltaY: 1e20 });
    const rotation = Number(flor.dataset.rotation);
    expect(Number.isFinite(rotation)).toBe(true);
    expect(Math.abs(rotation)).toBeLessThanOrEqual(180);
  });

  it('a roda salva o giro com o debounce', () => {
    vi.useFakeTimers();
    const { flor, visual } = loosePiece();
    const rotation = Number(flor.dataset.rotation) + 15;
    wheel(visual, { deltaY: 100 });
    vi.runAllTimers();
    const saved = JSON.parse(localStorage.getItem(COLAGENS_STORAGE_KEY) ?? '{}');
    expect(saved.pieces[0].rotation).toBeCloseTo(rotation, 1);
  });
});
