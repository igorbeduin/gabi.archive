import { describe, expect, it } from 'vitest';
import {
  SHEET,
  STAGE_HEIGHT,
  STAGE_WIDTH,
  stagePct,
  TRAYS,
} from '../../src/components/pages-content/Colagens/colagens-layout';
import { trayVariant } from '../../src/components/pages-content/Colagens/colagens-tray';

describe('bandejas do /colagens (#273)', () => {
  it('escolhe a variante pelo ?bandeja, com a 1 por padrão', () => {
    expect(trayVariant(null)).toBe(1);
    expect(trayVariant('1')).toBe(1);
    expect(trayVariant('2')).toBe(2);
    expect(trayVariant('3')).toBe(3);
    expect(trayVariant('4')).toBe(1);
    expect(trayVariant('abc')).toBe(1);
    expect(trayVariant('')).toBe(1);
  });

  it('as duas bandejas ficam dentro do palco, uma de cada lado, sem tocar a prancheta', () => {
    const { left, right } = TRAYS;
    for (const tray of [left, right]) {
      expect(tray.x).toBeGreaterThan(0);
      expect(tray.y).toBeGreaterThan(0);
      expect(tray.x + tray.width).toBeLessThan(STAGE_WIDTH);
      expect(tray.y + tray.height).toBeLessThan(STAGE_HEIGHT);
    }
    expect(left.x + left.width).toBeLessThan(SHEET.x);
    expect(right.x).toBeGreaterThan(SHEET.x + SHEET.width);
    // Simétricas em volta da prancheta central.
    expect(left.width).toBeCloseTo(right.width, 0);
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
