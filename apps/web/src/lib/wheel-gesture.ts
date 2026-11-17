/**
 * Roda do mouse em px e o gesto da roda sobre uma peça da colagem (#509).
 *
 * `wheelDeltaPixels` normaliza o `deltaMode` (linhas e páginas para px), o mesmo cálculo que o
 * texto rolável do Showcase usa (#370). `pieceWheelGesture` transforma um `WheelEvent` em giro ou
 * em mudança de tamanho: a roda sozinha gira; Shift + roda, Ctrl/⌘ + roda e a pinça do trackpad
 * (que o navegador manda como `wheel` com `ctrlKey`) mudam o tamanho.
 */

/** Altura de uma "linha" da roda (`deltaMode` 1), como a do navegador para texto comum. */
export const WHEEL_LINE_PX = 16;

/** Um "dente" da roda, em px (a roda comum manda ~100 px por dente no Chrome). */
export const WHEEL_NOTCH_PX = 100;

/** Giro por dente da roda, em graus. Trackpad manda deltas pequenos: o giro fica contínuo. */
export const WHEEL_ROTATE_DEG_PER_NOTCH = 15;

/** Fator de tamanho por dente da roda (multiplicativo: o mesmo passo em qualquer tamanho). */
export const WHEEL_SCALE_PER_NOTCH = 1.1;

/** Delta da roda em px: linhas (`deltaMode` 1) e páginas (`deltaMode` 2) viram px. */
export function wheelDeltaPixels(delta: number, deltaMode: number, pagePx: number): number {
  if (deltaMode === 1) {
    return delta * WHEEL_LINE_PX;
  }
  if (deltaMode === 2) {
    return delta * pagePx;
  }
  return delta;
}

export type WheelInput = Pick<
  WheelEvent,
  'deltaX' | 'deltaY' | 'deltaMode' | 'shiftKey' | 'ctrlKey' | 'metaKey'
>;

export type PieceWheelGesture =
  | { kind: 'rotate'; degrees: number }
  | { kind: 'scale'; factor: number }
  | null;

/**
 * O gesto da roda sobre uma peça. Rolar para baixo (`deltaY > 0`) gira no sentido horário e
 * diminui; para cima, anti-horário e aumenta. Com Shift o navegador costuma trocar o eixo
 * (`deltaX`, com `deltaY` 0), então o delta é `deltaY || deltaX`. Sem delta, `null`.
 */
export function pieceWheelGesture(input: WheelInput, pagePx: number): PieceWheelGesture {
  const resize = input.shiftKey || input.ctrlKey || input.metaKey;
  const raw = input.shiftKey ? input.deltaY || input.deltaX : input.deltaY;
  const px = wheelDeltaPixels(raw, input.deltaMode, pagePx);
  if (!Number.isFinite(px) || px === 0) {
    return null;
  }
  const notches = px / WHEEL_NOTCH_PX;
  if (resize) {
    return { kind: 'scale', factor: WHEEL_SCALE_PER_NOTCH ** -notches };
  }
  return { kind: 'rotate', degrees: notches * WHEEL_ROTATE_DEG_PER_NOTCH };
}
