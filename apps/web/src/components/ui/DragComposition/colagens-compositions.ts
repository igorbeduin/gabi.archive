/**
 * Colagens playground runtime — Drag + Rotate + Resize, always on.
 * Persist uses `COLAGENS_STORAGE_KEY` (`gabi:colagens:v3`) via collage-play-persist.
 * Does not import collage-editable.ts.
 */

import { pieceWheelGesture } from '../../../lib/wheel-gesture';
import {
  type CollagePlayPersistV1,
  clearCollagePlayPersist,
  PLAY_PERSIST_DEBOUNCE_MS,
  readCollagePlayPersist,
  writeCollagePlayPersist,
} from '../CollageEditable/collage-play-persist';

export const COLAGENS_SCALE_MIN = 0.2;
export const COLAGENS_SCALE_MAX = 3;
export const COLAGENS_SCALE_STEP = 0.01;

type PieceOrigin = {
  left: string;
  top: string;
  right: string;
  bottom: string;
  margin: string;
  position: string;
  zIndex: string;
  rotationAttr: string | null;
  scaleAttr: string | null;
  rotation: number;
  scale: number;
};

type BoardOrigin = {
  order: HTMLElement[];
  stackTop: string | undefined;
};

type PieceState = {
  x: number;
  y: number;
  rotation: number;
  scale: number;
  positioned: boolean;
};

type PersistHooks = {
  commit: (when: 'now' | 'soon') => void;
};

/**
 * Grid das janelas (#273): peça solta só na prancheta. `dropTarget` é a folha;
 * a peça largada com o centro fora dela volta para a sua célula. `onEdit`
 * avisa que a colagem começou (o título some): só quando uma peça fica solta
 * na folha, ao largar ou ao restaurar o salvo, nunca num clique sem arraste.
 */
export type ColagensOptions = {
  dropTarget?: () => Element | null;
  onEdit?: () => void;
  /** A peça foi agarrada ou ficou solta na folha: daqui em diante usa o original (#696). */
  onUse?: (piece: HTMLElement) => void;
  /** Disparado sempre que o conjunto de peças soltas na folha muda (colar, devolver, restaurar, #105). */
  onChange?: () => void;
  /** Peça segura pelo arraste (#509): a tooltip dos gestos da roda acompanha o ponteiro. */
  hold?: {
    start: (event: PointerEvent) => void;
    move: (event: PointerEvent) => void;
    end: () => void;
  };
};

const pieceOrigins = new WeakMap<HTMLElement, PieceOrigin>();
const boardOrigins = new WeakMap<HTMLElement, BoardOrigin>();
const pieceStates = new WeakMap<HTMLElement, PieceState>();
const boundCleanups = new WeakMap<HTMLElement, () => void>();

function round(value: number, digits = 2): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function clampNumber(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Giro em (-180, 180]. Por módulo, não por laço: um valor enorme (um `WheelEvent` sintético ou um
 * `localStorage` editado à mão) travava a aba no laço (#509). Valor não finito vira 0.
 */
function wrapRotation(degrees: number): number {
  if (!Number.isFinite(degrees)) {
    return 0;
  }
  const r = ((((degrees + 180) % 360) + 360) % 360) - 180;
  return r === -180 ? 180 : r;
}

function parseDatasetNumber(el: HTMLElement, key: 'rotation' | 'scale', fallback: number): number {
  const raw = Number.parseFloat(el.dataset[key] ?? '');
  return Number.isFinite(raw) ? raw : fallback;
}

function findBoard(root: ParentNode): HTMLElement | null {
  if (root instanceof HTMLElement && root.matches('.collage')) {
    return root;
  }
  return root.querySelector<HTMLElement>('.collage');
}

function getVisual(el: HTMLElement): HTMLElement | null {
  return el.querySelector<HTMLElement>('[data-colagens-visual]');
}

function getRotateHandle(el: HTMLElement): HTMLButtonElement | null {
  return el.querySelector<HTMLButtonElement>('[data-colagens-rotate]');
}

function getScaleInput(el: HTMLElement): HTMLInputElement | null {
  return el.querySelector<HTMLInputElement>('[data-colagens-scale]');
}

function getState(el: HTMLElement): PieceState {
  const existing = pieceStates.get(el);
  if (existing) {
    return existing;
  }
  const state: PieceState = {
    x: 0,
    y: 0,
    rotation: parseDatasetNumber(el, 'rotation', 0),
    scale: clampNumber(parseDatasetNumber(el, 'scale', 1), COLAGENS_SCALE_MIN, COLAGENS_SCALE_MAX),
    positioned: false,
  };
  pieceStates.set(el, state);
  return state;
}

/**
 * Posição em % do palco, não em px: o palco escala com a janela e a peça
 * arrastada acompanha (#35, coordenadas estáveis ao redimensionar). O estado
 * guarda px para a matemática do arraste e é ressincronizado com o DOM
 * (`syncFromDom`) antes de cada arraste e de cada snapshot.
 */
type BoardSize = { width: number; height: number };

function writePosition(el: HTMLElement, state: PieceState, size: BoardSize): void {
  if (size.width > 0 && size.height > 0) {
    el.style.left = `${round((state.x / size.width) * 100, 4)}%`;
    el.style.top = `${round((state.y / size.height) * 100, 4)}%`;
    return;
  }
  el.style.left = `${state.x}px`;
  el.style.top = `${state.y}px`;
}

function syncFromDom(el: HTMLElement, board: HTMLElement, state: PieceState): void {
  const boardRect = board.getBoundingClientRect();
  const rect = el.getBoundingClientRect();
  state.x = rect.left - boardRect.left;
  state.y = rect.top - boardRect.top;
}

function applyVisual(el: HTMLElement, state: PieceState): void {
  const visual = getVisual(el);
  if (visual) {
    visual.style.transform = `rotate(${state.rotation}deg) scale(${state.scale})`;
  }
  el.dataset.rotation = String(state.rotation);
  el.dataset.scale = String(state.scale);
  const scaleInput = getScaleInput(el);
  if (scaleInput && scaleInput.value !== String(state.scale)) {
    scaleInput.value = String(round(state.scale));
  }
  // Girar e escalar não mexem na posição: só o arraste (e
  // applyLockedPosition) a gravam. Regravar aqui com px de antes de um resize
  // faria a peça pular (#35).
}

function applyLockedPosition(el: HTMLElement, board: HTMLElement, state: PieceState): void {
  if (el.parentElement !== board) {
    board.appendChild(el);
  }
  el.style.position = 'absolute';
  writePosition(el, state, board.getBoundingClientRect());
  el.style.right = 'auto';
  el.style.bottom = 'auto';
  el.style.margin = '0';
}

function ensurePixelPosition(el: HTMLElement, board: HTMLElement, state: PieceState): void {
  // Sempre a partir do DOM: depois de um resize, o px guardado está velho.
  syncFromDom(el, board, state);
  if (state.positioned) {
    return;
  }
  state.positioned = true;
  applyLockedPosition(el, board, state);
}

function capturePieceOrigin(el: HTMLElement): void {
  if (pieceOrigins.has(el)) {
    return;
  }
  const state = getState(el);
  pieceOrigins.set(el, {
    left: el.style.left,
    top: el.style.top,
    right: el.style.right,
    bottom: el.style.bottom,
    margin: el.style.margin,
    position: el.style.position,
    zIndex: el.style.zIndex,
    rotationAttr: el.getAttribute('data-rotation'),
    scaleAttr: el.getAttribute('data-scale'),
    rotation: state.rotation,
    scale: state.scale,
  });
}

function captureBoardOrigin(board: HTMLElement, items: HTMLElement[]): void {
  if (boardOrigins.has(board)) {
    return;
  }
  boardOrigins.set(board, {
    order: [...items],
    stackTop: board.dataset.colagensStackTop,
  });
}

function restorePieceOrigin(el: HTMLElement): void {
  const origin = pieceOrigins.get(el);
  const state = getState(el);
  if (origin) {
    el.style.left = origin.left;
    el.style.top = origin.top;
    el.style.right = origin.right;
    el.style.bottom = origin.bottom;
    el.style.margin = origin.margin;
    el.style.position = origin.position;
    el.style.zIndex = origin.zIndex;
    if (origin.rotationAttr == null) {
      delete el.dataset.rotation;
    } else {
      el.dataset.rotation = origin.rotationAttr;
    }
    if (origin.scaleAttr == null) {
      delete el.dataset.scale;
    } else {
      el.dataset.scale = origin.scaleAttr;
    }
    state.rotation = origin.rotation;
    state.scale = origin.scale;
  }
  state.positioned = false;
  state.x = 0;
  state.y = 0;
  delete el.dataset.loose;
  delete el.dataset.selected;
  applyVisual(el, state);
}

/** Marca uma única peça como selecionada (no celular os controles aparecem só nela, #105). */
function selectPiece(board: HTMLElement, active: HTMLElement | null): void {
  for (const el of board.querySelectorAll<HTMLElement>('[data-colagens-piece][data-selected]')) {
    if (el !== active) {
      delete el.dataset.selected;
    }
  }
  if (active) {
    active.dataset.selected = 'true';
  }
}

/** O centro do desenho da peça está dentro da folha? */
function centerInside(el: HTMLElement, target: Element): boolean {
  const rect = (getVisual(el) ?? el).getBoundingClientRect();
  const area = target.getBoundingClientRect();
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  return cx >= area.left && cx <= area.right && cy >= area.top && cy <= area.bottom;
}

/** Depois de largar (ou de restaurar o salvo): fica solta na folha ou volta ao grid. */
function settle(el: HTMLElement, options: ColagensOptions | undefined): void {
  const target = options?.dropTarget?.();
  if (target && !centerInside(el, target)) {
    restorePieceOrigin(el);
    options?.onChange?.();
    return;
  }
  el.dataset.loose = 'true';
  options?.onEdit?.();
  options?.onUse?.(el);
  options?.onChange?.();
}

function pointerAngleDeg(el: HTMLElement, clientX: number, clientY: number): number {
  const visual = getVisual(el) ?? el;
  const rect = visual.getBoundingClientRect();
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  return (Math.atan2(clientY - cy, clientX - cx) * 180) / Math.PI;
}

/** Põe a peça acima das outras só pelo `z-index`, sem mexer no DOM. */
function raiseZ(el: HTMLElement, board: HTMLElement): void {
  const current = Number.parseInt(board.dataset.colagensStackTop ?? '20', 10);
  const next = Number.isFinite(current) ? current + 1 : 21;
  board.dataset.colagensStackTop = String(next);
  el.style.zIndex = String(next);
}

function bringToFront(el: HTMLElement, board: HTMLElement): void {
  raiseZ(el, board);
  board.appendChild(el);
}

function applyRotation(el: HTMLElement, state: PieceState, next: number): void {
  state.rotation = round(wrapRotation(next), 1);
  applyVisual(el, state);
}

function applyScale(el: HTMLElement, state: PieceState, next: number): void {
  if (!Number.isFinite(next)) {
    return;
  }
  state.scale = clampNumber(round(next), COLAGENS_SCALE_MIN, COLAGENS_SCALE_MAX);
  applyVisual(el, state);
}

function snapshotLayout(board: HTMLElement): CollagePlayPersistV1 {
  const rect = board.getBoundingClientRect();
  const items = [...board.querySelectorAll<HTMLElement>('[data-colagens-piece]')];
  const stackTop = Number.parseInt(board.dataset.colagensStackTop ?? '20', 10);

  return {
    v: 1,
    w: rect.width,
    h: rect.height,
    stackTop: Number.isFinite(stackTop) ? stackTop : 20,
    pieces: items.map((el) => {
      const state = getState(el);
      if (state.positioned && rect.width > 0) {
        syncFromDom(el, board, state);
      }
      const record: CollagePlayPersistV1['pieces'][number] = {
        id: el.dataset.colagensPiece ?? '',
        x: round(state.x),
        y: round(state.y),
        rotation: round(state.rotation, 1),
        scale: round(state.scale),
        moved: state.positioned,
      };
      const z = Number.parseInt(el.style.zIndex || '', 10);
      if (Number.isFinite(z)) {
        record.z = z;
      }
      return record;
    }),
  };
}

/** Uma peça do arranjo salvo: posição, giro, escala, camada e, se saiu do grid, onde parou. */
function restoreSavedPiece(
  el: HTMLElement,
  board: HTMLElement,
  piece: CollagePlayPersistV1['pieces'][number],
  ratio: { sx: number; sy: number },
  options?: ColagensOptions
): void {
  const state = getState(el);
  if (piece.moved) {
    state.x = piece.x * ratio.sx;
    state.y = piece.y * ratio.sy;
    state.positioned = true;
    // Marca como solta antes do `settle`: no celular retrato (#105), sem `data-loose` a peça
    // mede 0 × 0 e `centerInside` usaria o canto (left, top) em vez do centro real da peça.
    // Se estiver fora da folha, `restorePieceOrigin` dentro de `settle` remove `data-loose`.
    el.dataset.loose = 'true';
    applyLockedPosition(el, board, state);
  }
  applyRotation(el, state, piece.rotation);
  if (piece.scale != null) {
    applyScale(el, state, piece.scale);
  }
  if (piece.z != null) {
    el.style.zIndex = String(piece.z);
  }
  if (piece.moved) {
    settle(el, options);
  }
}

function applyLayout(
  board: HTMLElement,
  data: CollagePlayPersistV1,
  options?: ColagensOptions
): void {
  const rect = board.getBoundingClientRect();
  const ratio = {
    sx: data.w > 0 && rect.width > 0 ? rect.width / data.w : 1,
    sy: data.h > 0 && rect.height > 0 ? rect.height / data.h : 1,
  };
  const items = [...board.querySelectorAll<HTMLElement>('[data-colagens-piece]')];
  const byId = new Map(items.map((el) => [el.dataset.colagensPiece ?? '', el]));

  for (const piece of data.pieces) {
    const el = byId.get(piece.id);
    if (el) {
      restoreSavedPiece(el, board, piece, ratio, options);
    }
  }

  board.dataset.colagensStackTop = String(data.stackTop);
}

/**
 * Roda do mouse sobre a peça (#509): gira, ou muda o tamanho com Shift, Ctrl/⌘ ou a pinça do
 * trackpad (`pieceWheelGesture`). Só na peça solta na folha ou segura no arraste: no grid das
 * janelas, girar e escalar são da folha (#273), e lá a roda segue sem efeito. O valor exato fica
 * guardado entre os eventos: o trackpad manda deltas pequenos que o arredondamento de
 * `applyRotation`/`applyScale` engoliria.
 */
function bindWheel(
  el: HTMLElement,
  state: PieceState,
  signal: AbortSignal,
  persist?: PersistHooks
): void {
  const exact = { rotation: state.rotation, scale: state.scale };
  el.addEventListener(
    'wheel',
    (event) => {
      if (el.dataset.loose !== 'true' && !el.classList.contains('is-dragging')) {
        return;
      }
      const gesture = pieceWheelGesture(event, window.innerHeight);
      if (!gesture) {
        return;
      }
      event.preventDefault();
      if (gesture.kind === 'rotate') {
        const base =
          round(wrapRotation(exact.rotation), 1) === state.rotation
            ? exact.rotation
            : state.rotation;
        exact.rotation = wrapRotation(base + gesture.degrees);
        applyRotation(el, state, exact.rotation);
      } else {
        const base = round(exact.scale) === state.scale ? exact.scale : state.scale;
        exact.scale = clampNumber(base * gesture.factor, COLAGENS_SCALE_MIN, COLAGENS_SCALE_MAX);
        applyScale(el, state, exact.scale);
      }
      persist?.commit('soon');
    },
    { passive: false, signal }
  );
}

function bindPiece(
  el: HTMLElement,
  board: HTMLElement,
  persist?: PersistHooks,
  options?: ColagensOptions
): void {
  if (el.dataset.colagensBound === 'true') {
    return;
  }
  el.dataset.colagensBound = 'true';
  capturePieceOrigin(el);
  const state = getState(el);
  applyVisual(el, state);

  const controller = new AbortController();
  const { signal } = controller;
  const visual = getVisual(el);
  const rotateHandle = getRotateHandle(el);
  const scaleInput = getScaleInput(el);
  bindWheel(el, state, signal, persist);

  const startRotateSession = (event: PointerEvent, captureTarget: HTMLElement) => {
    event.preventDefault();
    event.stopPropagation();
    selectPiece(board, el);
    bringToFront(el, board);
    ensurePixelPosition(el, board, state);

    let rotating = true;
    const pointerId = event.pointerId;
    const originRotation = state.rotation;
    const originAngle = pointerAngleDeg(el, event.clientX, event.clientY);
    el.classList.add('is-dragging', 'is-rotating');

    const onPointerMove = (move: PointerEvent) => {
      if (!rotating || move.pointerId !== pointerId) {
        return;
      }
      move.preventDefault();
      move.stopPropagation();
      applyRotation(
        el,
        state,
        originRotation + (pointerAngleDeg(el, move.clientX, move.clientY) - originAngle)
      );
    };

    const endRotate = (end: PointerEvent) => {
      if (!rotating || end.pointerId !== pointerId) {
        return;
      }
      rotating = false;
      el.classList.remove('is-dragging', 'is-rotating');
      try {
        captureTarget.releasePointerCapture(end.pointerId);
      } catch {
        // jsdom / lost capture
      }
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', endRotate);
      window.removeEventListener('pointercancel', endRotate);
      persist?.commit('now');
    };

    try {
      captureTarget.setPointerCapture(event.pointerId);
    } catch {
      // jsdom / lost capture
    }
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', endRotate);
    window.addEventListener('pointercancel', endRotate);

    signal.addEventListener(
      'abort',
      () => {
        if (!rotating) {
          return;
        }
        rotating = false;
        el.classList.remove('is-dragging', 'is-rotating');
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', endRotate);
        window.removeEventListener('pointercancel', endRotate);
      },
      { once: true }
    );
  };

  rotateHandle?.addEventListener(
    'pointerdown',
    (event) => {
      if (event.button !== 0) {
        return;
      }
      startRotateSession(event, rotateHandle);
    },
    { signal }
  );

  if (visual) {
    let dragging = false;
    let pointerId: number | null = null;
    let startX = 0;
    let startY = 0;
    let originX = 0;
    let originY = 0;
    // O palco não muda de tamanho no meio de um arraste: mede uma vez.
    let boardSize: BoardSize = { width: 0, height: 0 };

    const cancelDrag = () => {
      if (!dragging) {
        return;
      }
      dragging = false;
      const prevId = pointerId;
      pointerId = null;
      el.classList.remove('is-dragging');
      options?.hold?.end();
      if (prevId !== null) {
        try {
          visual.releasePointerCapture(prevId);
        } catch {
          // jsdom / lost capture
        }
      }
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', endDrag);
      window.removeEventListener('pointercancel', endDrag);
    };

    const onPointerMove = (event: PointerEvent) => {
      if (!dragging || event.pointerId !== pointerId) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      state.x = originX + (event.clientX - startX);
      state.y = originY + (event.clientY - startY);
      writePosition(el, state, boardSize);
      options?.hold?.move(event);
    };

    const endDrag = (event: PointerEvent) => {
      if (!dragging || event.pointerId !== pointerId) {
        return;
      }
      cancelDrag();
      settle(el, options);
      persist?.commit('now');
    };

    visual.addEventListener(
      'pointerdown',
      (event) => {
        if (event.button !== 0) {
          return;
        }
        const target = event.target;
        if (
          target instanceof Element &&
          target.closest('[data-colagens-rotate], [data-colagens-scale]')
        ) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        selectPiece(board, el);
        bringToFront(el, board);
        ensurePixelPosition(el, board, state);
        dragging = true;
        pointerId = event.pointerId;
        startX = event.clientX;
        startY = event.clientY;
        originX = state.x;
        originY = state.y;
        boardSize = board.getBoundingClientRect();
        el.classList.add('is-dragging');
        try {
          visual.setPointerCapture(event.pointerId);
        } catch {
          // jsdom / lost capture
        }
        window.addEventListener('pointermove', onPointerMove);
        window.addEventListener('pointerup', endDrag);
        window.addEventListener('pointercancel', endDrag);
        options?.onUse?.(el);
        options?.hold?.start(event);
      },
      { signal }
    );

    // Pinça + giro com dois dedos no toque (#105): ativa só em peça solta na folha,
    // interrompendo o arraste de 1 dedo sem salto e sem alterar o desktop.
    let pinching = false;
    let pinchStartDist = 0;
    let pinchStartAngle = 0;
    let pinchStartScale = 1;
    let pinchStartRot = 0;

    const touchPair = (touches: TouchList) => {
      const a = touches[0];
      const b = touches[1];
      if (!a || !b) {
        return null;
      }
      const dx = b.clientX - a.clientX;
      const dy = b.clientY - a.clientY;
      return {
        dist: Math.hypot(dx, dy),
        angle: (Math.atan2(dy, dx) * 180) / Math.PI,
      };
    };

    el.addEventListener(
      'touchstart',
      (event) => {
        if (el.dataset.loose !== 'true' || event.touches.length !== 2) {
          return;
        }
        const pair = touchPair(event.touches);
        if (!pair || !(pair.dist >= 8)) {
          return;
        }
        cancelDrag();
        selectPiece(board, el);
        bringToFront(el, board);
        pinching = true;
        pinchStartDist = pair.dist;
        pinchStartAngle = pair.angle;
        pinchStartScale = state.scale;
        pinchStartRot = state.rotation;
        event.preventDefault();
      },
      { passive: false, signal }
    );

    el.addEventListener(
      'touchmove',
      (event) => {
        if (!pinching || event.touches.length !== 2) {
          return;
        }
        const pair = touchPair(event.touches);
        if (!pair) {
          return;
        }
        event.preventDefault();
        applyScale(el, state, pinchStartScale * (pair.dist / pinchStartDist));
        applyRotation(el, state, pinchStartRot + (pair.angle - pinchStartAngle));
        persist?.commit('soon');
      },
      { passive: false, signal }
    );

    const endPinch = () => {
      if (!pinching) {
        return;
      }
      pinching = false;
      persist?.commit('now');
    };
    el.addEventListener('touchend', endPinch, { signal });
    el.addEventListener('touchcancel', endPinch, { signal });

    // A tooltip some também quando a captura do ponteiro se perde (#509).
    visual.addEventListener('lostpointercapture', () => options?.hold?.end(), { signal });

    signal.addEventListener('abort', () => {
      pinching = false;
      cancelDrag();
    });
  }

  // Foco por teclado numa peça solta também a seleciona para exibir os controles no celular (#105).
  el.addEventListener(
    'focusin',
    () => {
      if (el.dataset.loose === 'true') {
        selectPiece(board, el);
      }
    },
    { signal }
  );

  scaleInput?.addEventListener(
    'pointerdown',
    (event) => {
      event.stopPropagation();
      selectPiece(board, el);
      // Só o `z-index`: reinserir a peça no DOM no meio do `pointerdown`
      // cancela o gesto do range, e o clique e o arraste do mouse não mudam
      // o valor (#271). O `z-index` novo já é o maior do palco.
      raiseZ(el, board);
    },
    { signal }
  );

  scaleInput?.addEventListener(
    'input',
    () => {
      applyScale(el, state, Number.parseFloat(scaleInput.value));
      persist?.commit('soon');
    },
    { signal }
  );

  scaleInput?.addEventListener(
    'change',
    () => {
      applyScale(el, state, Number.parseFloat(scaleInput.value));
      persist?.commit('now');
    },
    { signal }
  );

  boundCleanups.set(el, () => {
    controller.abort();
    delete el.dataset.colagensBound;
    el.classList.remove('is-dragging', 'is-rotating');
  });
}

export function initColagensCompositions(
  root: ParentNode = document,
  persistKey?: string,
  options?: ColagensOptions
): () => void {
  const board = findBoard(root);
  if (!board) {
    return () => undefined;
  }

  const items = [...board.querySelectorAll<HTMLElement>('[data-colagens-piece]')];
  captureBoardOrigin(board, items);

  let persistTimer = 0;
  const persist: PersistHooks | undefined = persistKey
    ? {
        commit(when) {
          const save = () => writeCollagePlayPersist(persistKey, snapshotLayout(board));
          if (when === 'soon') {
            window.clearTimeout(persistTimer);
            persistTimer = window.setTimeout(save, PLAY_PERSIST_DEBOUNCE_MS);
            return;
          }
          window.clearTimeout(persistTimer);
          save();
        },
      }
    : undefined;

  const flushPersist = () => persist?.commit('now');
  const onBoardPointerDown = (event: PointerEvent) => {
    const target = event.target;
    if (target instanceof Element && target.closest('[data-colagens-piece]')) {
      return;
    }
    selectPiece(board, null);
  };
  board.addEventListener('pointerdown', onBoardPointerDown);

  for (const item of items) {
    bindPiece(item, board, persist, options);
  }

  if (persistKey) {
    const stored = readCollagePlayPersist(persistKey);
    if (stored) {
      applyLayout(board, stored, options);
    }
    window.addEventListener('pagehide', flushPersist);
  }

  return () => {
    window.clearTimeout(persistTimer);
    board.removeEventListener('pointerdown', onBoardPointerDown);
    if (persistKey) {
      window.removeEventListener('pagehide', flushPersist);
    }
    for (const item of items) {
      boundCleanups.get(item)?.();
      boundCleanups.delete(item);
    }
  };
}

/**
 * Coloca uma peça direto na folha branca (toque na bandeja retrô do celular, #105).
 * Se a peça já estiver solta na folha, apenas a traz para frente e seleciona.
 */
export function placeColagensPieceOnSheet(
  root: ParentNode,
  pieceId: string,
  persistKey?: string,
  options?: ColagensOptions
): boolean {
  const board = findBoard(root);
  if (!board) {
    return false;
  }
  const el = board.querySelector<HTMLElement>(`[data-colagens-piece="${CSS.escape(pieceId)}"]`);
  const sheet = options?.dropTarget?.() ?? root.querySelector('[data-colagens-sheet]');
  if (!el || !sheet) {
    return false;
  }

  if (el.dataset.loose === 'true') {
    selectPiece(board, el);
    bringToFront(el, board);
    if (persistKey) {
      writeCollagePlayPersist(persistKey, snapshotLayout(board));
    }
    return true;
  }

  const boardRect = board.getBoundingClientRect();
  const sheetRect = sheet.getBoundingClientRect();
  if (!(boardRect.width > 0 && boardRect.height > 0 && sheetRect.width > 0)) {
    return false;
  }

  const looseCount = board.querySelectorAll('[data-colagens-piece][data-loose="true"]').length;
  const offsetX = ((looseCount % 3) - 1) * Math.min(26, sheetRect.width * 0.1);
  const offsetY = ((Math.floor(looseCount / 3) % 3) - 1) * Math.min(26, sheetRect.height * 0.08);

  const state = getState(el);
  el.dataset.loose = 'true';
  selectPiece(board, el);
  bringToFront(el, board);

  // Mede a peça já no tamanho solto da folha para centrar o desenho com precisão.
  const rect = el.getBoundingClientRect();
  const pieceW = rect.width || sheetRect.width * 0.32;
  const pieceH = rect.height || pieceW;
  state.x = sheetRect.left + sheetRect.width / 2 + offsetX - pieceW / 2 - boardRect.left;
  state.y = sheetRect.top + sheetRect.height / 2 + offsetY - pieceH / 2 - boardRect.top;
  state.positioned = true;
  applyLockedPosition(el, board, state);
  applyVisual(el, state);
  options?.onEdit?.();
  options?.onUse?.(el);
  options?.onChange?.();
  if (persistKey) {
    writeCollagePlayPersist(persistKey, snapshotLayout(board));
  }
  return true;
}

export function resetColagensCompositions(root: ParentNode, persistKey?: string): void {
  const board = findBoard(root);
  if (!board) {
    return;
  }
  if (persistKey) {
    clearCollagePlayPersist(persistKey);
  }

  const origin = boardOrigins.get(board);
  const items = origin?.order ?? [...board.querySelectorAll<HTMLElement>('[data-colagens-piece]')];

  for (const el of items) {
    restorePieceOrigin(el);
  }
  for (const el of items) {
    board.appendChild(el);
  }

  if (origin?.stackTop == null) {
    delete board.dataset.colagensStackTop;
  } else {
    board.dataset.colagensStackTop = origin.stackTop;
  }
}
