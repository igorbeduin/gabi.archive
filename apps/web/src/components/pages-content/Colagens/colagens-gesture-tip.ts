/**
 * Tooltip que ensina os gestos da roda (#509): aparece enquanto a pessoa segura uma peça com o
 * mouse, acompanha o ponteiro e some ao soltar. Só com mouse: no toque não existe roda. Não recebe
 * o ponteiro e fica fora do palco, então não entra na imagem exportada (que desenha só as peças
 * da folha, `colagens-export.ts`).
 */

/** Distância do ponteiro (px): à direita e abaixo, para não cobrir a mão do cursor. */
export const GESTURE_TIP_OFFSET = { x: 18, y: 22 } as const;

/** Folga mínima da borda da janela (px). */
const EDGE = 4;

type Point = { x: number; y: number };
type Size = { width: number; height: number };

/**
 * Canto superior esquerdo da tooltip: à direita e abaixo do ponteiro; perto da borda da janela,
 * vira para o outro lado (esquerda ou acima). Nunca sai da janela.
 */
export function gestureTipPosition(
  pointer: Point,
  tip: Size,
  viewport: Size
): { left: number; top: number } {
  let left = pointer.x + GESTURE_TIP_OFFSET.x;
  if (left + tip.width > viewport.width - EDGE) {
    left = pointer.x - GESTURE_TIP_OFFSET.x - tip.width;
  }
  let top = pointer.y + GESTURE_TIP_OFFSET.y;
  if (top + tip.height > viewport.height - EDGE) {
    top = pointer.y - GESTURE_TIP_OFFSET.y - tip.height;
  }
  const maxLeft = Math.max(EDGE, viewport.width - EDGE - tip.width);
  const maxTop = Math.max(EDGE, viewport.height - EDGE - tip.height);
  return {
    left: Math.min(maxLeft, Math.max(EDGE, left)),
    top: Math.min(maxTop, Math.max(EDGE, top)),
  };
}

export type GestureTip = {
  /** Começo do arraste de uma peça: mostra a tooltip, se o ponteiro é um mouse. */
  start(event: PointerEvent): void;
  /** O ponteiro andou com a peça segura. */
  move(event: PointerEvent): void;
  /** A peça foi solta (ou o gesto acabou de outro jeito). */
  end(): void;
};

/** Liga a tooltip (`[data-colagens-gesture-tip]`) ao arraste das peças. */
export function bindGestureTip(tip: HTMLElement): GestureTip {
  let visible = false;
  // O tamanho não muda com a peça segura: mede uma vez no começo, sem forçar layout a cada
  // `pointermove` (o arraste acabou de escrever a posição da peça).
  let size = { width: 0, height: 0 };

  const place = (event: PointerEvent) => {
    const { left, top } = gestureTipPosition({ x: event.clientX, y: event.clientY }, size, {
      width: window.innerWidth,
      height: window.innerHeight,
    });
    tip.style.left = `${Math.round(left)}px`;
    tip.style.top = `${Math.round(top)}px`;
  };

  return {
    start(event) {
      if (event.pointerType !== 'mouse') {
        return;
      }
      visible = true;
      tip.hidden = false;
      const rect = tip.getBoundingClientRect();
      size = { width: rect.width, height: rect.height };
      place(event);
    },
    move(event) {
      if (visible) {
        place(event);
      }
    },
    end() {
      visible = false;
      tip.hidden = true;
    },
  };
}
