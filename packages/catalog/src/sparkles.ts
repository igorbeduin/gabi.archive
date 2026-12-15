import { isHexColor } from './hex-color.ts';

/**
 * Brilhinhos do site (#770): o rastro do cursor e as explosões da Home, configuráveis no admin
 * (`/admin/site`, seção "Brilhinhos") pelo campo opcional `sparkles` do `site.json`. O formato da
 * estrela de quatro pontas e o movimento (`sparkle-motion.ts`) não mudam; o documento só escolhe a
 * cor e o tamanho.
 *
 * Sem configuração vale o "rosa misturado" que o dono escolheu no protótipo de 08/12/2026: a cor do
 * About (`--nav-about`) e, a cada 4 estrelas, a 4ª 2,5× maior (pequenas com raio de 3 a 6 px,
 * grandes de 7,5 a 15 px).
 *
 * A validação é escrita à mão, sem zod: o site a refaz no navegador antes de desenhar (ADR 016), e
 * o zod não entra no JS do cliente por isso. O `SiteConfigSchema` usa a mesma função.
 */

/** Limites do que o admin e a Function aceitam. */
export const SPARKLES_LIMITS = {
  /** Cores da lista: de 1 a 6. */
  colorsMax: 6,
  /** Raio base das estrelas pequenas (px): cada uma sai com raio entre o base e o dobro dele. */
  radiusMin: 1,
  radiusMax: 10,
  /** Mistura de tamanhos: 1 estrela grande a cada N (inteiro). */
  mixEveryMin: 2,
  mixEveryMax: 10,
  /** Fator das grandes sobre o tamanho sorteado da pequena. */
  mixScaleMin: 1.5,
  mixScaleMax: 4,
} as const;

/**
 * A configuração dos brilhinhos.
 *
 * Modelo das cores (o mais simples que cobre o protótipo): uma lista de hex e um interruptor de
 * gradiente. Sem gradiente, cada estrela sorteia uma cor da lista (cor única = lista de uma). Com
 * gradiente, toda estrela é pintada na diagonal pelas cores da lista, na ordem, com um brilho branco
 * pequeno no miolo: é o prata do protótipo (`SILVER_SPARKLE_COLORS`). Sem a lista, vale a cor do
 * About, e os brilhinhos acompanham quando ela muda no admin (#748).
 */
export type Sparkles = {
  /** De 1 a 6 hex; sem a lista, a cor do About (`--pixel-trail-color` da camada). */
  colors?: string[];
  /** Pinta cada estrela num gradiente diagonal pelas cores, com o brilho branco (o "Prata"). */
  gradient: boolean;
  /** Raio base das pequenas (px), de 1 a 10 (#848): cada uma tem raio entre `radius` e `2 × radius`. */
  radius: number;
  /** Mistura de tamanhos ligada. */
  mix: boolean;
  /** 1 grande a cada `mixEvery` estrelas (a última de cada grupo), de 2 a 10. */
  mixEvery: number;
  /** Fator das grandes, de 1,5 a 4. */
  mixScale: number;
};

/** O rosa misturado (#770): o padrão sem configuração no `site.json`. */
export const DEFAULT_SPARKLES: Readonly<Sparkles> = Object.freeze({
  gradient: false,
  radius: 3,
  mix: true,
  mixEvery: 4,
  mixScale: 2.5,
});

/** O prata do protótipo (#770): claro no alto à esquerda, chumbo embaixo à direita. */
export const SILVER_SPARKLE_COLORS: readonly string[] = Object.freeze([
  '#f7f9fb',
  '#b9c0c9',
  '#6e7681',
]);

/** O brilho do miolo da estrela em gradiente. */
export const SPARKLE_GLINT_COLOR = '#ffffff';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const inRange = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;

/** Um número com vírgula decimal, como o admin mostra (`2.5` → `2,5`). */
export const decimalComma = (value: number) => String(value).replace('.', ',');

const validMixEvery = (value: unknown): value is number =>
  inRange(value, SPARKLES_LIMITS.mixEveryMin, SPARKLES_LIMITS.mixEveryMax) &&
  Number.isInteger(value);

const validMixScale = (value: unknown): value is number =>
  inRange(value, SPARKLES_LIMITS.mixScaleMin, SPARKLES_LIMITS.mixScaleMax);

/** O problema das cores (sem o prefixo), ou `null`. */
function colorsError(colors: unknown): string | null {
  if (colors === undefined) {
    return null;
  }
  if (!Array.isArray(colors) || colors.length === 0 || colors.length > SPARKLES_LIMITS.colorsMax) {
    return `a lista precisa ter de 1 a ${SPARKLES_LIMITS.colorsMax} cores.`;
  }
  const bad = colors.findIndex((color) => !isHexColor(color));
  return bad === -1 ? null : `a cor ${bad + 1} precisa ser um hex de 6 algarismos, como #1a2b3c.`;
}

/**
 * O campo de onde vem o problema (#850): o admin mostra a mensagem ao lado dele, e não num resumo
 * que parece culpar a última coisa mexida. `config` é a configuração inteira (sem os interruptores).
 */
export type SparklesIssueField = 'config' | 'colors' | 'radius' | 'mixEvery' | 'mixScale';

/** O primeiro problema da configuração: o campo e a mensagem (a mesma de `sparklesError`). */
export type SparklesIssue = { field: SparklesIssueField; message: string };

/**
 * O primeiro problema de `value` como configuração dos brilhinhos, em português, ou `null` se ela é
 * válida. É a regra única: a Function do admin recusa o PUT com esta mensagem, a tela do admin não
 * deixa salvar, o `SiteConfigSchema` a usa e o site a refaz antes de desenhar.
 */
export function sparklesError(value: unknown): string | null {
  return sparklesIssue(value)?.message ?? null;
}

/** O primeiro problema de `value` com o campo de onde ele vem (#850), ou `null` se ela é válida. */
export function sparklesIssue(value: unknown): SparklesIssue | null {
  const problem = sparklesProblem(value);
  return problem && { field: problem[0], message: `Brilhinhos: ${problem[1]}` };
}

/** O campo e o problema, sem o prefixo "Brilhinhos: ". */
function sparklesProblem(value: unknown): [SparklesIssueField, string] | null {
  // Sem os interruptores em booleano, não é uma configuração (a tela nunca grava assim).
  if (!isRecord(value) || typeof value.gradient !== 'boolean' || typeof value.mix !== 'boolean') {
    return ['config', 'configuração inválida.'];
  }
  const L = SPARKLES_LIMITS;
  // Com a mistura desligada, a frequência e o fator não valem: um campo desligado não bloqueia.
  const mixOff = value.mix === false;
  const colors = colorsError(value.colors);
  const checks: [boolean, SparklesIssueField, string][] = [
    [colors === null, 'colors', colors ?? ''],
    [
      inRange(value.radius, L.radiusMin, L.radiusMax),
      'radius',
      `o tamanho das pequenas precisa ficar entre ${L.radiusMin} e ${L.radiusMax} px.`,
    ],
    [
      mixOff || validMixEvery(value.mixEvery),
      'mixEvery',
      `"Uma grande a cada" precisa ser um número inteiro de ${L.mixEveryMin} a ${L.mixEveryMax}.`,
    ],
    [
      mixOff || validMixScale(value.mixScale),
      'mixScale',
      `"Quantas vezes maior" precisa ficar entre ${decimalComma(L.mixScaleMin)} e ${decimalComma(L.mixScaleMax)}.`,
    ],
  ];
  const failed = checks.find(([ok]) => !ok);
  return failed ? [failed[1], failed[2]] : null;
}

/**
 * `value` como configuração dos brilhinhos, só com os campos conhecidos e os hex em minúsculas; um
 * valor inválido dá `null`.
 */
export function parseSparkles(value: unknown): Sparkles | null {
  if (sparklesError(value) !== null) {
    return null;
  }
  const v = value as Sparkles;
  return {
    ...(v.colors ? { colors: v.colors.map((color) => color.toLowerCase()) } : {}),
    gradient: v.gradient,
    radius: v.radius,
    mix: v.mix,
    // Mistura desligada: um valor fora da regra (que não bloqueia) volta ao padrão.
    mixEvery: validMixEvery(v.mixEvery) ? v.mixEvery : DEFAULT_SPARKLES.mixEvery,
    mixScale: validMixScale(v.mixScale) ? v.mixScale : DEFAULT_SPARKLES.mixScale,
  };
}

/** A configuração em vigor: a do documento, se válida, ou o rosa misturado. Nunca lança. */
export function resolveSparkles(value: unknown): Sparkles {
  if (value === undefined || value === null) {
    return { ...DEFAULT_SPARKLES };
  }
  return parseSparkles(value) ?? { ...DEFAULT_SPARKLES };
}

/**
 * A configuração do atributo `data-sparkles` da camada do site (JSON escrito pelo SSR). Texto
 * ausente, JSON quebrado ou valor inválido caem no padrão, sem lançar.
 */
export function sparklesFromAttribute(text: string | undefined | null): Sparkles {
  if (!text) {
    return { ...DEFAULT_SPARKLES };
  }
  try {
    return resolveSparkles(JSON.parse(text));
  } catch {
    return { ...DEFAULT_SPARKLES };
  }
}

/**
 * Raio externo (px) da `index`-ésima estrela (contando de 1, na ordem em que nasceram): a pequena
 * sorteia entre `radius` e `2 × radius`; com a mistura, a última de cada grupo de `mixEvery` sai
 * `mixScale` vezes maior.
 */
export function sparkleRadius(
  config: Sparkles,
  index: number,
  random: () => number = Math.random
): number {
  const small = config.radius * (1 + random());
  return config.mix && index % config.mixEvery === 0 ? small * config.mixScale : small;
}

/** A cor de uma estrela sem gradiente: uma da lista, sorteada, ou `fallback` sem a lista. */
export function sparkleColor(
  config: Sparkles,
  fallback: string,
  random: () => number = Math.random
): string {
  const colors = config.colors;
  // `random()` fica em [0, 1): o índice nunca passa do fim; lista vazia ou ausente dá `fallback`.
  return colors?.[Math.floor(random() * colors.length)] ?? fallback;
}

/**
 * O preenchimento de uma estrela para o `paintSparkle`: com gradiente, as cores da lista (ou a cor
 * do About, `fallback`); sem ele, a cor da estrela (`color`, sorteada ao nascer).
 */
export function sparkleFill(
  config: Sparkles,
  fallback: string,
  color: string
): { color: string } | { gradient: readonly string[] } {
  return config.gradient ? { gradient: config.colors ?? [fallback] } : { color };
}
