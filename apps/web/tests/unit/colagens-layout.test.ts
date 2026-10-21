import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { listColagensEntries, parseColagensManifest } from '@gabi/catalog';
import { describe, expect, it } from 'vitest';
import {
  colagensLayout,
  colagensStackTop,
  REFERENCE_IDS,
  SHEET,
  SHEET_PCT,
  toSheetCoords,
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

describe('colagensLayout (#34)', () => {
  it('has a reference place for every piece of the catalog, the sky included', () => {
    expect(pieces.map((piece) => piece.id)).toContain('colagem12');
    for (const piece of pieces) {
      expect(REFERENCE_IDS).toContain(piece.id);
    }
  });

  it('keeps every piece box centre inside the stage and out of the sheet', () => {
    const layouts = colagensLayout(pieces);
    for (const piece of pieces) {
      const layout = layouts.get(piece.id);
      expect(layout).toBeTruthy();
      if (!layout) {
        continue;
      }
      const heightPct = ((layout.width / layout.crop.aspect) * 16) / 9;
      const cx = layout.left + layout.width / 2;
      const cy = layout.top + heightPct / 2;
      expect(cx, piece.id).toBeGreaterThan(0);
      expect(cx, piece.id).toBeLessThan(100);
      expect(cy, piece.id).toBeGreaterThan(0);
      expect(cy, piece.id).toBeLessThan(100);
      expect(cx > 40 && cx < 60, `${piece.id} no miolo`).toBe(false);
    }
  });

  it('crops the transparent margin so the piece box is the visible drawing', () => {
    const [layout] = colagensLayout([{ id: 'colagem5', width: 1080, height: 1080 }]).values();
    // Cavalo: desenho de 745×1053 a partir de (97, 21) dentro da tela 1080×1080.
    expect(layout?.width).toBeCloseTo((180 / 1600) * 100, 1);
    expect(layout?.crop.aspect).toBeCloseTo(745 / 1053, 3);
    expect(layout?.crop.left).toBeCloseTo((-97 / 745) * 100, 1);
    expect(layout?.crop.width).toBeCloseTo((1080 / 745) * 100, 1);
  });

  it('uses the whole image when the file no longer matches the measured trim', () => {
    const [layout] = colagensLayout([{ id: 'colagem5', width: 600, height: 900 }]).values();
    expect(layout?.crop).toEqual({ left: -0, top: -0, width: 100, aspect: 600 / 900 });
  });

  it('puts unknown pieces in the trays, below the stack top used by bringToFront', () => {
    const layouts = colagensLayout([
      ...pieces,
      { id: 'nova-1', width: 100, height: 100 },
      { id: 'nova-2', width: 100, height: 100 },
    ]);
    const extra = [layouts.get('nova-1'), layouts.get('nova-2')];
    expect(extra[0]?.left).toBeLessThan(36);
    expect(extra[1]?.left).toBeGreaterThan(64);
    const top = colagensStackTop(layouts);
    for (const layout of layouts.values()) {
      expect(layout.z).toBeLessThanOrEqual(top);
    }
  });
});

describe('prancheta (#35)', () => {
  it('is a 2:3 portrait sheet centred on the stage, inside the free centre', () => {
    expect(SHEET.width / SHEET.height).toBeCloseTo(2 / 3, 2);
    expect(SHEET_PCT.left + SHEET_PCT.width / 2).toBeCloseTo(50, 0);
    expect(SHEET_PCT.left).toBeGreaterThan(35);
    expect(SHEET_PCT.left + SHEET_PCT.width).toBeLessThan(65);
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
