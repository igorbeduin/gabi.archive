import { contrastRatio, hexLuminance, relativeLuminance } from '@gabi/catalog';

/**
 * Conta do seletor de cor da fonte (#764): a razão de contraste entre a cor do título e a
 * luminância média da mídia atrás dele (média da luminância relativa da região, mapeada por
 * `object-fit: cover` centrado, e a razão do WCAG; era a base da heurística do site até a #771).
 * O admin não importa código do site; a conta do WCAG vem do `@gabi/catalog`. Tudo aqui é puro,
 * sem DOM.
 */

/** Razão mínima do WCAG AA para texto (1.4.3). Só avisa: o salvamento não é bloqueado (#720). */
export const AA_TEXT_RATIO = 4.5;

export type Rect = { x: number; y: number; width: number; height: number };
export type SourceRect = { sx: number; sy: number; sw: number; sh: number };

/**
 * Retângulo da caixa (coordenadas da prévia) → pixels da mídia sob `object-fit: cover` e
 * `object-position: center`, preso dentro da mídia e com pelo menos 1 px de origem.
 */
export function coverSourceRect(
  media: { width: number; height: number },
  box: { width: number; height: number },
  rect: Rect
): SourceRect {
  if (media.width <= 0 || media.height <= 0 || box.width <= 0 || box.height <= 0) {
    return { sx: 0, sy: 0, sw: Math.max(1, media.width), sh: Math.max(1, media.height) };
  }
  const scale = Math.max(box.width / media.width, box.height / media.height);
  const offsetX = (media.width * scale - box.width) / 2;
  const offsetY = (media.height * scale - box.height) / 2;
  const x0 = clamp((rect.x + offsetX) / scale, 0, media.width);
  const y0 = clamp((rect.y + offsetY) / scale, 0, media.height);
  const x1 = clamp((rect.x + rect.width + offsetX) / scale, 0, media.width);
  const y1 = clamp((rect.y + rect.height + offsetY) / scale, 0, media.height);
  const sw = Math.min(media.width, Math.max(1, x1 - x0));
  const sh = Math.min(media.height, Math.max(1, y1 - y0));
  return { sx: Math.min(x0, media.width - sw), sy: Math.min(y0, media.height - sh), sw, sh };
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

/** O retângulo do título relativo à prévia (os dois vêm do `getBoundingClientRect`). */
export function relativeRect(outer: Rect, inner: Rect): Rect {
  return { x: inner.x - outer.x, y: inner.y - outer.y, width: inner.width, height: inner.height };
}

/** O pixel da mídia sob um ponto da prévia (o conta-gotas pelo canvas): coordenadas inteiras. */
export function sourcePixelAt(
  media: { width: number; height: number },
  box: { width: number; height: number },
  point: { x: number; y: number }
): { sx: number; sy: number } {
  const { sx, sy } = coverSourceRect(media, box, { ...point, width: 0, height: 0 });
  return {
    sx: Math.min(media.width - 1, Math.floor(sx)),
    sy: Math.min(media.height - 1, Math.floor(sy)),
  };
}

/** Luminância relativa média de pixels RGBA (o `getImageData`); sem pixels, `null`. */
export function averageLuminance(data: ArrayLike<number>): number | null {
  const pixels = Math.floor(data.length / 4);
  if (pixels === 0) {
    return null;
  }
  let sum = 0;
  for (let i = 0; i < pixels * 4; i += 4) {
    sum += relativeLuminance(data[i] ?? 0, data[i + 1] ?? 0, data[i + 2] ?? 0);
  }
  return sum / pixels;
}

/**
 * Luminância relativa média de cada coluna da amostra (#766), da esquerda para a direita. A amostra
 * é a região do título reduzida a `width` × n pixels, então cada coluna é um trecho do título. Sem
 * pixels ou sem largura, lista vazia.
 */
export function columnLuminances(data: ArrayLike<number>, width: number): number[] {
  const pixels = Math.floor(data.length / 4);
  if (width <= 0 || pixels === 0) {
    return [];
  }
  const sums = new Array<number>(width).fill(0);
  const counts = new Array<number>(width).fill(0);
  for (let p = 0; p < pixels; p++) {
    const i = p * 4;
    const column = p % width;
    sums[column] += relativeLuminance(data[i] ?? 0, data[i + 1] ?? 0, data[i + 2] ?? 0);
    counts[column] += 1;
  }
  return sums.flatMap((sum, column) => (counts[column] ? [sum / counts[column]] : []));
}

/** RGB de 0 a 255 → hex de 6 algarismos em minúsculas, o formato que o campo salva. */
export function rgbToHex(r: number, g: number, b: number): string {
  return `#${[r, g, b].map((n) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, '0')).join('')}`;
}

/**
 * A razão com uma casa, em pt-BR ("6,9:1"). Corta em vez de arredondar: 4,49 aparece como 4,4 e
 * nunca como um "4,5" que não passa.
 */
export function formatRatio(ratio: number): string {
  return `${(Math.floor(ratio * 10) / 10).toFixed(1).replace('.', ',')}:1`;
}

export type ContrastReport = {
  text: string;
  passes: boolean;
  ratio: number | null;
  /** Razão do pior trecho (#766), só quando a média passa AA e um trecho fica abaixo. */
  worst: number | null;
};

/** O fundo atrás do título: a luminância média e a de cada trecho (coluna) da amostra. */
export type Background = { average: number; columns?: readonly number[] };

/**
 * O que a prévia diz do contraste: `color` é o hex validado ou `null` ("sem cor", letra preta com
 * halo branco, que não é medida); `background` é a luminância média da região atrás do título (e
 * a de cada trecho dela), ou `null` quando a mídia não pôde ser lida.
 *
 * Num fundo dividido, a média pode passar AA com um trecho do título ilegível (#766): aí o texto
 * ganha o aviso do pior trecho. O aviso é só informativo, como o de sempre (#720).
 */
export function contrastReport(
  color: string | null,
  background: Background | null
): ContrastReport {
  if (!color) {
    return {
      text: 'Sem cor: letra preta com halo branco, como hoje. O contraste não é medido.',
      passes: true,
      ratio: null,
      worst: null,
    };
  }
  if (background === null) {
    return {
      text: 'Contraste indisponível: não foi possível ler a mídia de hover.',
      passes: true,
      ratio: null,
      worst: null,
    };
  }
  const text = hexLuminance(color);
  const ratio = contrastRatio(text, background.average);
  if (ratio < AA_TEXT_RATIO) {
    return {
      text: `Contraste ${formatRatio(ratio)}, abaixo de AA (4,5:1): o título pode ficar difícil de ler. Dá para salvar assim.`,
      passes: false,
      ratio,
      worst: null,
    };
  }
  const worst = Math.min(...(background.columns ?? []).map((l) => contrastRatio(text, l)));
  if (worst >= AA_TEXT_RATIO) {
    return {
      text: `Contraste ${formatRatio(ratio)}, passa AA (4,5:1).`,
      passes: true,
      ratio,
      worst: null,
    };
  }
  return {
    text: `Contraste ${formatRatio(ratio)} pela média, mas um trecho do título fica em ${formatRatio(worst)}, abaixo de AA (4,5:1): esse trecho pode ficar difícil de ler. Dá para salvar assim.`,
    passes: false,
    ratio,
    worst,
  };
}
