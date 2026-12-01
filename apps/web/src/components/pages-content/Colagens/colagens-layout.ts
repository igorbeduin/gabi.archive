/**
 * Disposição do `/colagens` (#273, dono em 09/11/2026): a prancheta no centro
 * é o maior conteúdo do palco, e as peças começam num grid dentro de duas
 * janelas estreitas, uma de cada lado, com a mesma altura da prancheta. Peça
 * solta só existe na prancheta; largada fora dela, volta para a sua célula
 * (`colagens-compositions.ts`).
 *
 * O palco é 16:9 (1600×900) e cabe na viewport; tudo sai em % dele. Os PNGs
 * são recortes sobre telas maiores, com margem transparente (`colagem1`…
 * `colagem11` são 1080×1080), então o recorte visível de cada um (medido com
 * `sharp().trim()`) vira a caixa da peça: o `<img>` entra recortado dentro dela
 * (`crop`). Assim arrastar, girar e os controles ficam presos ao desenho, não
 * à margem transparente, e a peça cabe inteira na célula do grid.
 */

export const STAGE_WIDTH = 1600;
export const STAGE_HEIGHT = 900;

/**
 * Prancheta (#35): folha branca 2:3 no centro do palco, em px do palco. É o
 * maior conteúdo da tela e tem a altura das janelas laterais (#273). É a área
 * que a exportação (#36) salva.
 */
export const SHEET = { x: 550, y: 50, width: 500, height: 750 } as const;

/** O mesmo retângulo em % do palco (para o CSS). */
export const SHEET_PCT = {
  left: (SHEET.x / STAGE_WIDTH) * 100,
  top: (SHEET.y / STAGE_HEIGHT) * 100,
  width: (SHEET.width / STAGE_WIDTH) * 100,
  height: (SHEET.height / STAGE_HEIGHT) * 100,
} as const;

export type Rect = { x: number; y: number; width: number; height: number };

/**
 * Bandejas (#273): duas janelas estreitas dos dois lados da prancheta, com a
 * mesma altura dela, em px do palco. As margens de fora ficam livres para o
 * MENU (esquerda) e o VOLTAR, o idioma e a música (direita).
 */
export const TRAY_GAP = 24;
export const TRAY_WIDTH = 290;
/** Barra de título da janela (px do palco); o CSS da barra mede o mesmo (2,5cqw). */
export const TRAY_BAR = 40;
/** Respiro entre a borda da janela e o grid. */
export const TRAY_PAD = 12;
/** Respiro dentro de cada célula, em volta da peça. */
export const CELL_PAD = 10;
export const TRAY_COLUMNS = 2;

export const TRAYS = {
  left: {
    x: SHEET.x - TRAY_GAP - TRAY_WIDTH,
    y: SHEET.y,
    width: TRAY_WIDTH,
    height: SHEET.height,
  },
  right: {
    x: SHEET.x + SHEET.width + TRAY_GAP,
    y: SHEET.y,
    width: TRAY_WIDTH,
    height: SHEET.height,
  },
} as const;

export type TraySide = keyof typeof TRAYS;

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

/** Células do grid de uma janela, linha a linha, para `count` peças. */
export function trayCells(side: TraySide, count: number): Rect[] {
  const tray = TRAYS[side];
  const body = {
    x: tray.x + TRAY_PAD,
    y: tray.y + TRAY_BAR + TRAY_PAD,
    width: tray.width - 2 * TRAY_PAD,
    height: tray.height - TRAY_BAR - 2 * TRAY_PAD,
  };
  const rows = Math.max(1, Math.ceil(count / TRAY_COLUMNS));
  const cellWidth = body.width / TRAY_COLUMNS;
  const cellHeight = body.height / rows;
  return Array.from({ length: count }, (_, index) => ({
    x: body.x + (index % TRAY_COLUMNS) * cellWidth,
    y: body.y + Math.floor(index / TRAY_COLUMNS) * cellHeight,
    width: cellWidth,
    height: cellHeight,
  }));
}

/**
 * Recorte visível dentro do PNG: deslocamento e tamanho, em px do arquivo, e o
 * tamanho do arquivo em que foi medido (`src`). Se o admin trocar o arquivo
 * por outro de tamanho diferente, o recorte não vale mais e a imagem inteira
 * passa a contar como desenho.
 */
type Trim = { x: number; y: number; w: number; h: number; src: { w: number; h: number } };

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
 * Janela e recorte de cada peça do catálogo. O lado vem da prancha da página
 * 15 de `portfoliodigital 2.pdf` (#34): o que estava na metade esquerda fica na
 * janela da esquerda. Dentro da janela, a ordem é a do catálogo.
 */
const PIECES: Record<string, { side: TraySide; trim: Trim }> = {
  colagem12: { side: 'left', trim: { x: 0, y: 0, w: 1080, h: 1080, src: { w: 1080, h: 1080 } } },
  colagem9: { side: 'left', trim: { x: 71, y: 377, w: 939, h: 327, src: { w: 1080, h: 1080 } } },
  colagem6: { side: 'left', trim: { x: 232, y: 190, w: 616, h: 735, src: { w: 1080, h: 1080 } } },
  colagem1: { side: 'left', trim: { x: 259, y: 112, w: 539, h: 796, src: { w: 1080, h: 1080 } } },
  'colagem-05': { side: 'left', trim: { x: 24, y: 17, w: 221, h: 219, src: { w: 266, h: 257 } } },
  colagem4: { side: 'left', trim: { x: 122, y: 0, w: 834, h: 1080, src: { w: 1080, h: 1080 } } },
  'colagem-14': { side: 'left', trim: { x: 36, y: 1, w: 162, h: 301, src: { w: 237, h: 310 } } },
  colagem5: { side: 'left', trim: { x: 97, y: 21, w: 745, h: 1053, src: { w: 1080, h: 1080 } } },
  colagem10: { side: 'left', trim: { x: 211, y: 314, w: 658, h: 429, src: { w: 1080, h: 1080 } } },
  colagem11: { side: 'right', trim: { x: 348, y: 324, w: 384, h: 438, src: { w: 1080, h: 1080 } } },
  colagem3: { side: 'right', trim: { x: 135, y: 0, w: 810, h: 1080, src: { w: 1080, h: 1080 } } },
  'colagem-02': { side: 'right', trim: { x: 22, y: 33, w: 348, h: 261, src: { w: 435, h: 323 } } },
  colagem7: { side: 'right', trim: { x: 161, y: 67, w: 758, h: 947, src: { w: 1080, h: 1080 } } },
  colagem8: { side: 'right', trim: { x: 346, y: 401, w: 394, h: 281, src: { w: 1080, h: 1080 } } },
  colagem2: { side: 'right', trim: { x: 135, y: 0, w: 810, h: 1080, src: { w: 1080, h: 1080 } } },
  'colagem-10': { side: 'right', trim: { x: 39, y: 38, w: 274, h: 248, src: { w: 362, h: 312 } } },
  'colagem-16': { side: 'right', trim: { x: 45, y: 19, w: 365, h: 291, src: { w: 455, h: 342 } } },
};

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

/** Recorte que vale para o PNG atual: o medido, ou a imagem inteira se o arquivo mudou. */
function trimFor(trim: Trim | undefined, natural: { width: number; height: number }) {
  return trim && trim.src.w === natural.width && trim.src.h === natural.height
    ? trim
    : { x: 0, y: 0, w: natural.width, h: natural.height };
}

function cropOf(trim: Omit<Trim, 'src'>, natural: { width: number; height: number }) {
  return {
    left: round((-trim.x / trim.w) * 100),
    top: round((-trim.y / trim.h) * 100),
    width: round((natural.width / trim.w) * 100),
    aspect: trim.w / trim.h,
  };
}

/** Caixa da peça centrada na célula, inteira dentro dela, sem giro. */
function placeInCell(cell: Rect, crop: PieceLayout['crop'], z: number): PieceLayout {
  const innerWidth = cell.width - 2 * CELL_PAD;
  const innerHeight = cell.height - 2 * CELL_PAD;
  const width = Math.min(innerWidth, innerHeight * crop.aspect);
  const height = width / crop.aspect;
  return {
    left: round(((cell.x + (cell.width - width) / 2) / STAGE_WIDTH) * 100),
    top: round(((cell.y + (cell.height - height) / 2) / STAGE_HEIGHT) * 100),
    width: round((width / STAGE_WIDTH) * 100),
    rotation: 0,
    z,
    crop,
  };
}

/**
 * Disposição inicial: cada peça numa célula do grid da sua janela. Peça nova
 * no catálogo (sem lado em `PIECES`) alterna esquerda e direita e usa a
 * imagem inteira como desenho.
 */
export function colagensLayout(
  pieces: readonly { id: string; width: number; height: number }[]
): Map<string, PieceLayout> {
  const bySide: Record<TraySide, { id: string; crop: PieceLayout['crop'] }[]> = {
    left: [],
    right: [],
  };
  let unknown = 0;
  for (const piece of pieces) {
    const known = PIECES[piece.id];
    const side: TraySide = known ? known.side : unknown++ % 2 === 0 ? 'left' : 'right';
    bySide[side].push({ id: piece.id, crop: cropOf(trimFor(known?.trim, piece), piece) });
  }

  const byId = new Map<string, PieceLayout>();
  let z = 1;
  for (const side of ['left', 'right'] as const) {
    const cells = trayCells(side, bySide[side].length);
    bySide[side].forEach((entry, index) => {
      byId.set(entry.id, placeInCell(cells[index] as Rect, entry.crop, z++));
    });
  }
  // Na ordem do catálogo, como a página lê.
  return new Map(pieces.map((piece) => [piece.id, byId.get(piece.id) as PieceLayout]));
}

/**
 * O `sizes` da imagem da peça na bandeja (#696): a fração do palco que ela ocupa. O palco é 16:9 e
 * cabe na tela, então a largura dele é a da tela até essa proporção e, acima dela, sai da altura.
 */
export function pieceSizes(layout: PieceLayout): string {
  const ofBoard = (layout.width * layout.crop.width) / 100;
  const ofHeight = (ofBoard * STAGE_WIDTH) / STAGE_HEIGHT;
  return `(max-aspect-ratio: ${STAGE_WIDTH}/${STAGE_HEIGHT}) ${round(ofBoard)}vw, ${round(ofHeight)}dvh`;
}

/**
 * Topo da pilha para o `bringToFront` (`data-colagens-stack-top`): a próxima
 * peça agarrada fica acima de todas.
 */
export function colagensStackTop(layouts: ReadonlyMap<string, PieceLayout>): number {
  return Math.max(20, ...[...layouts.values()].map((layout) => layout.z));
}

/** Ids com janela e recorte medidos (para os testes). */
export const KNOWN_PIECE_IDS = Object.keys(PIECES);
