/**
 * Disposição inicial das peças do `/colagens` nas bandejas laterais (#34).
 *
 * Coordenadas tiradas da página 15 de `portfoliodigital 2.pdf` (prancha
 * 1600×900): cada peça diz onde fica o **desenho visível** (centro e largura,
 * em px da prancha) e o giro. Os PNGs são recortes sobre telas maiores, com
 * margem transparente (`colagem1`…`colagem11` são 1080×1080), então o recorte
 * visível de cada um (medido com `sharp().trim()`) vira a caixa da peça: o
 * `<img>` entra recortado dentro dela (`crop`). Assim arrastar, girar e os
 * controles (girar/escala) ficam presos ao desenho, não à margem transparente,
 * que nas bandejas cobriria as peças vizinhas.
 *
 * O palco é 16:9 e cabe na viewport; tudo sai em % dele. O centro (36–64 %)
 * fica livre para a prancheta (#35).
 */

export const STAGE_WIDTH = 1600;
export const STAGE_HEIGHT = 900;

/**
 * Prancheta (#35): folha branca 2:3 no centro da prancha, em px do palco
 * (página 15: x 577→1022, y 115→785). É a área que a exportação (#36) salva.
 */
export const SHEET = { x: 577, y: 115, width: 446, height: 669 } as const;

/** O mesmo retângulo em % do palco (para o CSS). */
export const SHEET_PCT = {
  left: (SHEET.x / STAGE_WIDTH) * 100,
  top: (SHEET.y / STAGE_HEIGHT) * 100,
  width: (SHEET.width / STAGE_WIDTH) * 100,
  height: (SHEET.height / STAGE_HEIGHT) * 100,
} as const;

export type Rect = { x: number; y: number; width: number; height: number };

/**
 * Bandejas (#273): as zonas de assets dos dois lados da prancheta, em px do
 * palco. Ficam a `TRAY_GAP` da borda do palco e da prancheta, na altura toda
 * do palco. São decoração: por baixo das peças, fora da folha (a exportação
 * recorta a folha, #36), sem mudar a disposição das peças (#34).
 */
export const TRAY_GAP = 20;

export const TRAYS = {
  left: {
    x: TRAY_GAP,
    y: TRAY_GAP,
    width: SHEET.x - 2 * TRAY_GAP,
    height: STAGE_HEIGHT - 2 * TRAY_GAP,
  },
  right: {
    x: SHEET.x + SHEET.width + TRAY_GAP,
    y: TRAY_GAP,
    width: STAGE_WIDTH - (SHEET.x + SHEET.width) - 2 * TRAY_GAP,
    height: STAGE_HEIGHT - 2 * TRAY_GAP,
  },
} as const;

/** Retângulo em px do palco → `left/top/width/height` em % do palco (CSS). */
export function stagePct(rect: Rect): Rect {
  return {
    x: (rect.x / STAGE_WIDTH) * 100,
    y: (rect.y / STAGE_HEIGHT) * 100,
    width: (rect.width / STAGE_WIDTH) * 100,
    height: (rect.height / STAGE_HEIGHT) * 100,
  };
}

/**
 * Converte um retângulo medido na tela (ex.: `getBoundingClientRect()` de uma
 * peça) para coordenadas da prancheta, em frações da folha (0 = borda
 * esquerda/superior, 1 = direita/inferior; fora da folha dá < 0 ou > 1). Como
 * palco e folha escalam juntos, o resultado não muda ao redimensionar a janela.
 * Base da exportação (#36). Use o retângulo da caixa da peça: o giro e a
 * escala ficam no `[data-colagens-visual]` e precisam ser aplicados à parte.
 */
export function toSheetCoords(rect: Rect, sheet: Rect): Rect {
  return {
    x: (rect.x - sheet.x) / sheet.width,
    y: (rect.y - sheet.y) / sheet.height,
    width: rect.width / sheet.width,
    height: rect.height / sheet.height,
  };
}

/**
 * Recorte visível dentro do PNG: deslocamento e tamanho, em px do arquivo, e o
 * tamanho do arquivo em que foi medido (`src`). Se o admin trocar o arquivo
 * por outro de tamanho diferente, o recorte não vale mais e a imagem inteira
 * passa a contar como desenho.
 */
type Trim = { x: number; y: number; w: number; h: number; src: { w: number; h: number } };

type Placement = {
  /** Centro do desenho visível na prancha (px). */
  cx: number;
  cy: number;
  /** Largura do desenho visível na prancha (px). */
  width: number;
  rotation: number;
  z: number;
  /** Recorte visível do PNG atual (px do arquivo). */
  trim: Trim;
};

export type PieceLayout = {
  /** Caixa do desenho visível: % da largura do palco. */
  left: number;
  /** % da altura do palco. */
  top: number;
  /** % da largura do palco. */
  width: number;
  rotation: number;
  z: number;
  /** Recorte do `<img>` dentro da caixa (em % da caixa) e proporção da caixa. */
  crop: { left: number; top: number; width: number; aspect: number };
};

/**
 * Bandeja esquerda (0–36 %) e direita (64–100 %), na ordem de camadas da
 * referência. `colagem12` (céu) é peça comum (#34); a prancha não o mostra,
 * então ele fica por baixo, no alto da bandeja esquerda.
 */
const REFERENCE: Record<string, Placement> = {
  // Bandeja esquerda
  colagem12: {
    cx: 245,
    cy: 225,
    width: 150,
    rotation: 6,
    z: 1,
    trim: { x: 0, y: 0, w: 1080, h: 1080, src: { w: 1080, h: 1080 } },
  },
  colagem9: {
    cx: 410,
    cy: 137,
    width: 180,
    rotation: -3,
    z: 2,
    trim: { x: 71, y: 377, w: 939, h: 327, src: { w: 1080, h: 1080 } },
  },
  colagem6: {
    cx: 197,
    cy: 361,
    width: 165,
    rotation: 0,
    z: 3,
    trim: { x: 232, y: 190, w: 616, h: 735, src: { w: 1080, h: 1080 } },
  },
  colagem1: {
    cx: 400,
    cy: 533,
    width: 200,
    rotation: -2,
    z: 4,
    trim: { x: 259, y: 112, w: 539, h: 796, src: { w: 1080, h: 1080 } },
  },
  'colagem-05': {
    cx: 78,
    cy: 485,
    width: 113,
    rotation: 0,
    z: 5,
    trim: { x: 24, y: 17, w: 221, h: 219, src: { w: 266, h: 257 } },
  },
  colagem4: {
    cx: 176,
    cy: 669,
    width: 255,
    rotation: -4,
    z: 6,
    trim: { x: 122, y: 0, w: 834, h: 1080, src: { w: 1080, h: 1080 } },
  },
  'colagem-14': {
    cx: 497,
    cy: 527,
    width: 85,
    rotation: 0,
    z: 7,
    trim: { x: 36, y: 1, w: 162, h: 301, src: { w: 237, h: 310 } },
  },
  colagem5: {
    cx: 160,
    cy: 728,
    width: 180,
    rotation: 0,
    z: 8,
    trim: { x: 97, y: 21, w: 745, h: 1053, src: { w: 1080, h: 1080 } },
  },
  colagem10: {
    cx: 424,
    cy: 782,
    width: 182,
    rotation: -3,
    z: 9,
    trim: { x: 211, y: 314, w: 658, h: 429, src: { w: 1080, h: 1080 } },
  },
  // Bandeja direita
  // Sapatilhas por cima da foto verde, como na prancha.
  colagem11: {
    cx: 1175,
    cy: 160,
    width: 106,
    rotation: 0,
    z: 11,
    trim: { x: 348, y: 324, w: 384, h: 438, src: { w: 1080, h: 1080 } },
  },
  colagem3: {
    cx: 1207,
    cy: 357,
    width: 250,
    rotation: -3,
    z: 10,
    trim: { x: 135, y: 0, w: 810, h: 1080, src: { w: 1080, h: 1080 } },
  },
  // Abaixo da prancha: o canto superior direito tem "voltar" e música.
  'colagem-02': {
    cx: 1449,
    cy: 220,
    width: 182,
    rotation: 0,
    z: 12,
    trim: { x: 22, y: 33, w: 348, h: 261, src: { w: 435, h: 323 } },
  },
  colagem7: {
    cx: 1465,
    cy: 362,
    width: 150,
    rotation: 0,
    z: 13,
    trim: { x: 161, y: 67, w: 758, h: 947, src: { w: 1080, h: 1080 } },
  },
  colagem8: {
    cx: 1105,
    cy: 426,
    width: 86,
    rotation: 15,
    z: 14,
    trim: { x: 346, y: 401, w: 394, h: 281, src: { w: 1080, h: 1080 } },
  },
  colagem2: {
    cx: 1400,
    cy: 613,
    width: 265,
    rotation: 5,
    z: 15,
    trim: { x: 135, y: 0, w: 810, h: 1080, src: { w: 1080, h: 1080 } },
  },
  'colagem-10': {
    cx: 1489,
    cy: 653,
    width: 142,
    rotation: 0,
    z: 16,
    trim: { x: 39, y: 38, w: 274, h: 248, src: { w: 362, h: 312 } },
  },
  // Encostado na prancheta, acima do hint/"recomeçar" que ficam sob a folha.
  'colagem-16': {
    cx: 1010,
    cy: 742,
    width: 192,
    rotation: 0,
    z: 17,
    trim: { x: 45, y: 19, w: 365, h: 291, src: { w: 455, h: 342 } },
  },
};

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

/** Caixa do desenho visível (em % do palco) onde a referência mostra, e o recorte do PNG. */
export function placeFromReference(
  placement: Placement,
  natural: { width: number; height: number }
): PieceLayout {
  const trim =
    placement.trim.src.w === natural.width && placement.trim.src.h === natural.height
      ? placement.trim
      : { x: 0, y: 0, w: natural.width, h: natural.height };
  const scale = placement.width / trim.w;
  const visibleLeft = placement.cx - placement.width / 2;
  const visibleTop = placement.cy - (trim.h * scale) / 2;
  return {
    left: round((visibleLeft / STAGE_WIDTH) * 100),
    top: round((visibleTop / STAGE_HEIGHT) * 100),
    width: round((placement.width / STAGE_WIDTH) * 100),
    rotation: placement.rotation,
    z: placement.z,
    crop: cropOf(trim, natural),
  };
}

function cropOf(trim: Trim | Omit<Trim, 'src'>, natural: { width: number; height: number }) {
  return {
    left: round((-trim.x / trim.w) * 100),
    top: round((-trim.y / trim.h) * 100),
    width: round((natural.width / trim.w) * 100),
    aspect: trim.w / trim.h,
  };
}

/**
 * Peça sem lugar na referência (nova no catálogo): fila na base das bandejas,
 * alternando esquerda e direita, por cima das outras.
 */
function fallbackLayout(slot: number, natural: { width: number; height: number }): PieceLayout {
  const side = slot % 2 === 0 ? 0 : 1;
  const column = Math.floor(slot / 2) % 4;
  const row = Math.floor(slot / 8);
  return {
    left: side === 0 ? 2 + column * 8 : 66 + column * 8,
    top: Math.max(2, 84 - row * 14),
    width: 7,
    rotation: 0,
    z: 30 + slot,
    crop: cropOf({ x: 0, y: 0, w: natural.width, h: natural.height }, natural),
  };
}

export function colagensLayout(
  pieces: readonly { id: string; width: number; height: number }[]
): Map<string, PieceLayout> {
  const layouts = new Map<string, PieceLayout>();
  let slot = 0;
  for (const piece of pieces) {
    const placement = REFERENCE[piece.id];
    layouts.set(
      piece.id,
      placement ? placeFromReference(placement, piece) : fallbackLayout(slot++, piece)
    );
  }
  return layouts;
}

/**
 * Topo da pilha para o `bringToFront` (`data-colagens-stack-top`): a próxima
 * peça agarrada fica acima de todas, inclusive das que caíram na fila.
 */
export function colagensStackTop(layouts: ReadonlyMap<string, PieceLayout>): number {
  return Math.max(20, ...[...layouts.values()].map((layout) => layout.z));
}

/** Ids com lugar na referência (para os testes). */
export const REFERENCE_IDS = Object.keys(REFERENCE);
