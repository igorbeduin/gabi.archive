import { describe, expect, it } from 'vitest';
import {
  AA_TEXT_RATIO,
  averageLuminance,
  columnLuminances,
  contrastReport,
  coverSourceRect,
  formatRatio,
  relativeRect,
  rgbToHex,
  sourcePixelAt,
} from '../../src/lib/text-color-contrast';

/** #764 — contraste da cor da fonte contra a mídia de hover e a amostragem da região do título. */

const rgba = (...pixels: [number, number, number][]) =>
  pixels.flatMap(([r, g, b]) => [r, g, b, 255]);

describe('averageLuminance', () => {
  it('é a média da luminância relativa dos pixels', () => {
    expect(averageLuminance(rgba([255, 255, 255]))).toBe(1);
    expect(averageLuminance(rgba([0, 0, 0]))).toBe(0);
    expect(averageLuminance(rgba([255, 255, 255], [0, 0, 0]))).toBe(0.5);
  });

  it('sem pixels, não há medida', () => {
    expect(averageLuminance([])).toBeNull();
  });
});

describe('contrastReport', () => {
  it('mede a cor contra o fundo e diz se passa AA', () => {
    const black = contrastReport('#000000', { average: 1 });
    expect(black).toMatchObject({ ratio: 21, passes: true });
    expect(black.text).toBe('Contraste 21,0:1, passa AA (4,5:1).');
  });

  it('abaixo de 4,5:1 avisa, sem bloquear', () => {
    const white = contrastReport('#ffffff', { average: 1 });
    expect(white.passes).toBe(false);
    expect(white.text).toContain('Contraste 1,0:1, abaixo de AA (4,5:1)');
    expect(white.text).toContain('Dá para salvar assim.');
  });

  it('o limiar é 4,5:1 e o número nunca arredonda para cima', () => {
    // #767676 sobre o branco é 4,54:1; #777777, 4,48:1.
    expect(contrastReport('#767676', { average: 1 }).passes).toBe(true);
    const below = contrastReport('#777777', { average: 1 });
    expect(below.passes).toBe(false);
    expect(below.ratio).toBeLessThan(AA_TEXT_RATIO);
    expect(below.text).toContain('4,4:1');
  });

  it('sem cor (halo) ou sem leitura da mídia, não mede', () => {
    expect(contrastReport(null, { average: 1 })).toMatchObject({ ratio: null, passes: true });
    expect(contrastReport(null, { average: 1 }).text).toContain('halo branco');
    expect(contrastReport('#000000', null)).toMatchObject({ ratio: null, passes: true });
    expect(contrastReport('#000000', null).text).toContain('indisponível');
  });
});

describe('pior trecho do título (#766)', () => {
  // Amostra 4 × 2: as duas colunas da esquerda brancas, as duas da direita pretas.
  const W: [number, number, number] = [255, 255, 255];
  const K: [number, number, number] = [0, 0, 0];
  const split = rgba(W, W, K, K, W, W, K, K);

  it('a luminância de cada coluna, da esquerda para a direita', () => {
    expect(columnLuminances(split, 4)).toEqual([1, 1, 0, 0]);
    expect(columnLuminances(rgba([255, 255, 255], [0, 0, 0]), 1)).toEqual([0.5]);
    expect(columnLuminances([], 4)).toEqual([]);
    expect(columnLuminances(split, 0)).toEqual([]);
  });

  it('num fundo dividido, a média passa AA mas o pior trecho avisa, sem bloquear', () => {
    const background = {
      average: averageLuminance(split) ?? 0,
      columns: columnLuminances(split, 4),
    };
    // #1a1a1a sobre a média exata de metade branca e metade preta: 9,1:1; sobre o preto, 1,2:1.
    const report = contrastReport('#1a1a1a', background);
    expect(report.ratio).toBeGreaterThanOrEqual(AA_TEXT_RATIO);
    expect(report.worst).toBeLessThan(AA_TEXT_RATIO);
    expect(report.passes).toBe(false);
    expect(report.text).toBe(
      'Contraste 9,1:1 pela média, mas um trecho do título fica em 1,2:1, abaixo de AA (4,5:1): esse trecho pode ficar difícil de ler. Dá para salvar assim.'
    );
    // Sem as colunas, só a média: é o que dava antes da #766.
    expect(contrastReport('#1a1a1a', { average: 0.5 }).text).toBe(
      'Contraste 9,1:1, passa AA (4,5:1).'
    );
  });

  it('num fundo uniforme, nenhum aviso a mais', () => {
    const white = rgba(W, W, W, W);
    const report = contrastReport('#1a1a1a', {
      average: averageLuminance(white) ?? 0,
      columns: columnLuminances(white, 4),
    });
    expect(report).toMatchObject({ passes: true, worst: null });
    expect(report.text).toBe('Contraste 17,4:1, passa AA (4,5:1).');
  });

  it('com a média abaixo de AA, o aviso é o de sempre', () => {
    const report = contrastReport('#ffffff', { average: 1, columns: [1, 0] });
    expect(report).toMatchObject({ passes: false, worst: null });
    expect(report.text).toContain('Contraste 1,0:1, abaixo de AA (4,5:1)');
    expect(report.text).not.toContain('trecho');
  });
});

describe('formatRatio e rgbToHex', () => {
  it('uma casa, vírgula, cortando', () => {
    expect(formatRatio(6.96)).toBe('6,9:1');
    expect(formatRatio(4.499)).toBe('4,4:1');
    expect(formatRatio(21)).toBe('21,0:1');
  });

  it('o hex do pixel é o formato salvo (minúsculas, 6 algarismos)', () => {
    expect(rgbToHex(51, 102, 153)).toBe('#336699');
    expect(rgbToHex(0, 0, 0)).toBe('#000000');
    expect(rgbToHex(255, 300, -4)).toBe('#ffff00');
  });
});

describe('amostragem da região (object-fit: cover)', () => {
  it('a mídia da mesma proporção da prévia mapeia direto, na escala', () => {
    expect(
      coverSourceRect(
        { width: 160, height: 100 },
        { width: 320, height: 200 },
        { x: 0, y: 100, width: 160, height: 100 }
      )
    ).toEqual({ sx: 0, sy: 50, sw: 80, sh: 50 });
  });

  it('a mídia quadrada numa prévia 16:10 corta em cima e embaixo', () => {
    // Escala 16 (320 / 20): a altura vira 320 e sobram 60 px em cima e embaixo.
    const rect = coverSourceRect(
      { width: 20, height: 20 },
      { width: 320, height: 200 },
      { x: 0, y: 160, width: 320, height: 40 }
    );
    expect(rect).toEqual({ sx: 0, sy: 13.75, sw: 20, sh: 2.5 });
  });

  it('fica dentro da mídia, com 1 px no mínimo', () => {
    const rect = coverSourceRect(
      { width: 10, height: 10 },
      { width: 100, height: 100 },
      { x: 95, y: 95, width: 50, height: 50 }
    );
    expect(rect.sx + rect.sw).toBeLessThanOrEqual(10);
    expect(rect.sy + rect.sh).toBeLessThanOrEqual(10);
    expect(rect.sw).toBeGreaterThanOrEqual(1);
    expect(rect.sh).toBeGreaterThanOrEqual(1);
  });

  it('o retângulo do título é relativo à prévia', () => {
    expect(
      relativeRect(
        { x: 100, y: 50, width: 400, height: 250 },
        { x: 112, y: 260, width: 200, height: 30 }
      )
    ).toEqual({ x: 12, y: 210, width: 200, height: 30 });
  });

  it('o conta-gotas pega o pixel inteiro sob o ponto, dentro da mídia', () => {
    const media = { width: 20, height: 20 };
    const box = { width: 320, height: 200 };
    expect(sourcePixelAt(media, box, { x: 0, y: 0 })).toEqual({ sx: 0, sy: 3 });
    expect(sourcePixelAt(media, box, { x: 160, y: 100 })).toEqual({ sx: 10, sy: 10 });
    expect(sourcePixelAt(media, box, { x: 320, y: 200 })).toEqual({ sx: 19, sy: 16 });
  });
});
