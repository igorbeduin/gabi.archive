import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { listColagensEntries, parseColagensManifest } from '@gabi/catalog';
import { describe, expect, it } from 'vitest';
import {
  CELL_PAD,
  colagensLayout,
  colagensStackTop,
  KNOWN_PIECE_IDS,
  type PieceLayout,
  pieceSizes,
  SHEET,
  SHEET_PCT,
  STAGE_HEIGHT,
  STAGE_WIDTH,
  stagePct,
  TRAY_BAR,
  TRAYS,
  toSheetCoords,
  trayCells,
} from '../../src/components/pages-content/Colagens/colagens-layout';

const manifest = parseColagensManifest(
  JSON.parse(
    readFileSync(
      join(
        dirname(fileURLToPath(import.meta.url)),
        '../../../../packages/catalog/db/colagens.manifest.json'
      ),
      'utf8'
    )
  )
);
const pieces = listColagensEntries(manifest);

/** Caixa da peça em px do palco (a altura sai da proporção do recorte). */
function boxPx(layout: PieceLayout) {
  const width = (layout.width / 100) * STAGE_WIDTH;
  return {
    x: (layout.left / 100) * STAGE_WIDTH,
    y: (layout.top / 100) * STAGE_HEIGHT,
    width,
    height: width / layout.crop.aspect,
  };
}

function inside(
  inner: { x: number; y: number; width: number; height: number },
  outer: typeof inner
) {
  const eps = 0.5; // arredondamento a 2 casas do %
  return (
    inner.x >= outer.x - eps &&
    inner.y >= outer.y - eps &&
    inner.x + inner.width <= outer.x + outer.width + eps &&
    inner.y + inner.height <= outer.y + outer.height + eps
  );
}

function overlaps(a: { x: number; y: number; width: number; height: number }, b: typeof a) {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

describe('colagensLayout: grid nas janelas (#273)', () => {
  it('conhece a janela e o recorte de toda peça do catálogo, o céu incluído', () => {
    expect(pieces.map((piece) => piece.id)).toContain('colagem12');
    for (const piece of pieces) {
      expect(KNOWN_PIECE_IDS).toContain(piece.id);
    }
  });

  it('põe cada peça inteira, sem giro, dentro da área do grid da sua janela, fora da folha', () => {
    const layouts = colagensLayout(pieces);
    const bodies = Object.values(TRAYS).map((tray) => ({
      x: tray.x,
      y: tray.y + TRAY_BAR,
      width: tray.width,
      height: tray.height - TRAY_BAR,
    }));
    for (const piece of pieces) {
      const layout = layouts.get(piece.id) as PieceLayout;
      const box = boxPx(layout);
      expect(layout.rotation, piece.id).toBe(0);
      expect(
        bodies.some((body) => inside(box, body)),
        `${piece.id} dentro de uma janela`
      ).toBe(true);
      expect(overlaps(box, SHEET), `${piece.id} fora da folha`).toBe(false);
    }
  });

  it('não sobrepõe duas peças: cada uma tem a sua célula', () => {
    const boxes = [...colagensLayout(pieces).entries()].map(([id, layout]) => ({
      id,
      box: boxPx(layout),
    }));
    for (const [index, a] of boxes.entries()) {
      for (const b of boxes.slice(index + 1)) {
        expect(overlaps(a.box, b.box), `${a.id} × ${b.id}`).toBe(false);
      }
    }
  });

  it('recorta a margem transparente: a caixa da peça é o desenho visível', () => {
    const [layout] = colagensLayout([{ id: 'colagem5', width: 1080, height: 1080 }]).values();
    // Cavalo: desenho de 745×1053 a partir de (97, 21) dentro da tela 1080×1080.
    expect(layout?.crop.aspect).toBeCloseTo(745 / 1053, 3);
    expect(layout?.crop.left).toBeCloseTo((-97 / 745) * 100, 1);
    expect(layout?.crop.width).toBeCloseTo((1080 / 745) * 100, 1);
  });

  it('usa a imagem inteira quando o arquivo não bate mais com o recorte medido', () => {
    const [layout] = colagensLayout([{ id: 'colagem5', width: 600, height: 900 }]).values();
    expect(layout?.crop).toEqual({ left: -0, top: -0, width: 100, aspect: 600 / 900 });
  });

  it('alterna peças novas entre as janelas, abaixo do topo da pilha do bringToFront', () => {
    const layouts = colagensLayout([
      ...pieces,
      { id: 'nova-1', width: 100, height: 100 },
      { id: 'nova-2', width: 100, height: 100 },
    ]);
    const left = boxPx(layouts.get('nova-1') as PieceLayout);
    const right = boxPx(layouts.get('nova-2') as PieceLayout);
    expect(inside(left, TRAYS.left)).toBe(true);
    expect(inside(right, TRAYS.right)).toBe(true);
    const top = colagensStackTop(layouts);
    for (const layout of layouts.values()) {
      expect(layout.z).toBeLessThanOrEqual(top);
    }
  });

  it('divide a janela em 2 colunas, abaixo da barra de título', () => {
    const cells = trayCells('left', 5);
    expect(cells).toHaveLength(5);
    expect(new Set(cells.map((cell) => cell.x)).size).toBe(2);
    expect(new Set(cells.map((cell) => cell.y)).size).toBe(3);
    for (const cell of cells) {
      expect(cell.y).toBeGreaterThanOrEqual(TRAYS.left.y + TRAY_BAR);
      expect(inside(cell, TRAYS.left)).toBe(true);
      expect(cell.width).toBeGreaterThan(2 * CELL_PAD);
    }
  });
});

describe('janelas (#273)', () => {
  it('ficam dentro do palco, uma de cada lado, sem tocar a folha, simétricas', () => {
    const { left, right } = TRAYS;
    for (const tray of [left, right]) {
      expect(tray.x).toBeGreaterThan(0);
      expect(tray.y).toBeGreaterThan(0);
      expect(tray.x + tray.width).toBeLessThan(STAGE_WIDTH);
      expect(tray.y + tray.height).toBeLessThan(STAGE_HEIGHT);
    }
    expect(left.x + left.width).toBeLessThan(SHEET.x);
    expect(right.x).toBeGreaterThan(SHEET.x + SHEET.width);
    expect(SHEET.x - (left.x + left.width)).toBe(right.x - (SHEET.x + SHEET.width));
    expect(left.width).toBe(right.width);
  });

  it('têm a altura da folha e são mais estreitas: a folha é o maior conteúdo', () => {
    for (const tray of Object.values(TRAYS)) {
      expect(tray.y).toBe(SHEET.y);
      expect(tray.height).toBe(SHEET.height);
      expect(tray.width).toBeLessThan(SHEET.width);
    }
  });

  it('deixam livres os cantos de fora (MENU à esquerda, VOLTAR e idioma à direita)', () => {
    // O MENU e o VOLTAR ocupam ~170px de cada canto superior na prancha de 1600.
    expect(TRAYS.left.x).toBeGreaterThan(170);
    expect(STAGE_WIDTH - (TRAYS.right.x + TRAYS.right.width)).toBeGreaterThan(170);
  });

  it('converte px do palco em % para o CSS', () => {
    expect(stagePct({ x: 160, y: 90, width: 800, height: 450 })).toEqual({
      x: 10,
      y: 10,
      width: 50,
      height: 50,
    });
  });
});

describe('prancheta (#35)', () => {
  it('is a 2:3 portrait sheet centred on the stage, between the two windows', () => {
    expect(SHEET.width / SHEET.height).toBeCloseTo(2 / 3, 2);
    expect(SHEET_PCT.left + SHEET_PCT.width / 2).toBeCloseTo(50, 0);
    expect(SHEET_PCT.top + SHEET_PCT.height).toBeLessThan(100);
  });

  it('converts a piece rect to sheet fractions, the same at any window size', () => {
    const at = (scale: number) => {
      const sheet = {
        x: SHEET.x * scale + 10,
        y: SHEET.y * scale + 5,
        width: SHEET.width * scale,
        height: SHEET.height * scale,
      };
      const piece = {
        x: (SHEET.x + 100) * scale + 10,
        y: (SHEET.y + 200) * scale + 5,
        width: 80 * scale,
        height: 60 * scale,
      };
      return toSheetCoords(piece, sheet);
    };
    const small = at(1366 / 1600);
    const big = at(2560 / 1600);
    expect(small.x).toBeCloseTo(100 / SHEET.width, 6);
    expect(small.y).toBeCloseTo(200 / SHEET.height, 6);
    expect(big).toEqual(
      expect.objectContaining({ x: expect.closeTo(small.x, 6), y: expect.closeTo(small.y, 6) })
    );
    expect(big.width).toBeCloseTo(small.width, 6);
  });
});

describe('pieceSizes (#696)', () => {
  it('é a largura do arquivo inteiro no palco, pela largura da tela ou pela altura', () => {
    for (const [id, layout] of colagensLayout(pieces)) {
      const imagePx = ((layout.width * layout.crop.width) / 100 / 100) * STAGE_WIDTH;
      const match = /^\(max-aspect-ratio: 1600\/900\) ([\d.]+)vw, ([\d.]+)dvh$/.exec(
        pieceSizes(layout)
      );
      expect(match, id).not.toBeNull();
      expect((Number(match?.[1]) / 100) * STAGE_WIDTH, id).toBeCloseTo(imagePx, 0);
      expect((Number(match?.[2]) / 100) * STAGE_HEIGHT, id).toBeCloseTo(imagePx, 0);
    }
  });
});
