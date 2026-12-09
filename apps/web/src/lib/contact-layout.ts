/**
 * Composição dos links da `/contato` (#627) no quadro de 1920 × 1080 das páginas 16 e 17 do
 * portfólio: a "diagonal alternada" aprovada pelo dono em 22/11/2026. Recebe a quantidade de
 * links (vinda do `site.json`, editado no admin) e, opcionalmente, os rótulos, e devolve onde fica
 * a estrela de cada um, quanto ele gira, até onde o rótulo pode ir e a altura da área de clique;
 * nada aqui depende de qual contato é. Os rótulos só pesam quando um é mais largo que
 * `LABEL_MAX` (letras largas, #745), pela largura dos glifos da Archivo Narrow.
 *
 * - O 1º link fica na âncora do "Instagram" do PDF, 32 px acima (#715), e o último na mesma direção
 *   da diagonal do PDF, 15 % mais longe; os do meio ficam na mesma diagonal, entre os dois.
 * - Giro alternado pela posição: 1º +5,9°, 2º −7,5°, 3º +5,9°…; o último é sempre −7,5°.
 * - Se não couber sem encostar, a diagonal desce (mesma direção) até o limite de baixo do quadro; só
 *   depois disso a letra diminui, até 70 % do tamanho do PDF. Se nem assim couber (8 ou 9 links), o
 *   rótulo dos links que sobem logo abaixo de um que desce fica mais curto (o componente diminui a
 *   letra só desse rótulo). Até `MAX_GUARANTEED_LINKS` nada encosta em nada; acima disso os passos
 *   encolhem por igual e links vizinhos podem encostar.
 */

import { CONTACT_SITE_LABEL_MAX } from '@gabi/catalog';
import { glyphWidth } from './archivo-narrow-widths';

/** Um ponto no quadro de 1920 × 1080, em px do quadro. */
export type FramePoint = { x: number; y: number };

/** Onde fica e quanto gira um link (grupo estrela + rótulo). Ângulos em graus, positivo = horário. */
export type ContactLinkPlacement = FramePoint & {
  /** Giro do link inteiro (o rótulo). */
  rotate: number;
  /** Giro da estrela no quadro (não relativo ao link). */
  starRotate: number;
  /** Maior largura do rótulo, em px do quadro na letra do PDF (antes da `scale`). */
  labelMax: number;
  /** Altura da área de clique sem invadir a dos vizinhos, em px do quadro (já na `scale`). */
  hit: number;
};

export type ContactLinksLayout = {
  /** Fator da letra, da estrela e dos vãos dos links (1 = o tamanho do PDF). */
  scale: number;
  links: ContactLinkPlacement[];
};

/** Centro da estrela do "Instagram" (1º link) e do "Email" (último) na página 16. */
export const FIRST_LINK_ANCHOR: FramePoint = { x: 1464, y: 424 };
export const LAST_LINK_ANCHOR: FramePoint = { x: 1250, y: 676 };

/**
 * Ajuste fino da #715 (pedido da Gabi na revisão de 02/12/2026: "subir um pouquinho mais o
 * Instagram" e "deixar eles um pouquinho mais separados pela tela"). A diagonal, os giros e a ordem
 * da #627 não mudam; mudam só onde ela começa e o espaçamento:
 * - `FIRST_LINK_RAISE`: a diagonal inteira começa 32 px do quadro acima da âncora do PDF (24 px numa
 *   tela de 1440 × 900), sem mudar o x: a borda direita do 1º rótulo fica onde estava.
 * - `LINKS_SPREAD`: os passos entre os links crescem 15 % quando há espaço embaixo (até 5 links no
 *   quadro); com 6 ou 7 links a diagonal já vai até o fundo, e quem ganha é a letra, com o espaço
 *   que a subida do 1º libera.
 * Valores moderados, a aprovar no beta pelo dono.
 */
export const FIRST_LINK_RAISE = 32;
export const LINKS_SPREAD = 1.15;
/** Onde a diagonal começa: a estrela do 1º link (mais de um link). */
export const LINKS_START: FramePoint = {
  x: FIRST_LINK_ANCHOR.x,
  y: FIRST_LINK_ANCHOR.y - FIRST_LINK_RAISE,
};

/** Giros da página 16: o "Instagram" desce para a direita, o "Email" sobe. */
export const FALLING_ROTATION = 5.9;
export const FALLING_STAR_ROTATION = 10.5;
export const RISING_ROTATION = -7.5;

/** Piso da letra dos links: 70 % do tamanho do PDF. */
export const MIN_LINKS_SCALE = 0.7;

/**
 * Até quantos links a regra garante que nada encosta (com rótulo de até `LABEL_MAX`). O admin deixa
 * salvar no máximo `CONTACT_LINKS_MAX` do `@gabi/catalog` (7 desde a #714); os 9 daqui continuam
 * valendo para um `site.json` salvo antes, com 8 ou 9 links, que a página mostra inteiro.
 */
export const MAX_GUARANTEED_LINKS = 9;

/** Tamanho do rótulo no PDF e o vão entre a estrela e ele, em px do quadro. */
export const LABEL_FONT_SIZE = 57.5;
const STAR_GAP = 0.3 * LABEL_FONT_SIZE;
/** Altura do link (a estrela de 68 px do PDF) e metade da largura da estrela, em px do quadro. */
const LINK_HEIGHT = 68;
const STAR_HALF_WIDTH = 35;
/**
 * Rótulo mais longo de todos os links: "Instagram do archive" (356 px na Archivo Narrow de 57,5 px),
 * com folga para a letra pequena, que o navegador desenha um pouco mais larga que a proporção. O
 * componente diminui a letra do rótulo que passar disso.
 */
export const LABEL_MAX = 370;
/**
 * Menor rótulo que a regra aceita encurtar: o "Email", 99 px pelos glifos (`labelWidth`). O valor
 * continua o de antes da medida por glifo, e o `labelFit` tolera os 2 px (`LABEL_FIT_TOLERANCE`).
 */
const LABEL_MIN = 97;
/** Folga mínima entre dois links, em px do quadro. */
const LINK_CLEARANCE = 12;
/** Folga do fundo da estrela do último link até a borda de baixo do quadro e do rótulo à direita. */
const FRAME_MARGIN = 24;
const FRAME_WIDTH = 1920;
const FRAME_HEIGHT = 1080;

/** Direção da diagonal: do 1º ao último link da página 16, x por unidade de y. */
const DIAGONAL_X_PER_Y =
  (LAST_LINK_ANCHOR.x - FIRST_LINK_ANCHOR.x) / (LAST_LINK_ANCHOR.y - FIRST_LINK_ANCHOR.y);
/** dx por dy da diagonal, positivo: o link seguinte fica à esquerda. */
const SLOPE = -DIAGONAL_X_PER_Y;
const COS_TILT = Math.cos((7.5 * Math.PI) / 180);

const tan = (degrees: number) => Math.tan((degrees * Math.PI) / 180);
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
const round = (value: number) => Math.round(value * 10) / 10;

/** Giro do link `index` de `count`: alternado, com o último sempre subindo. */
export function linkRotation(index: number, count: number): number {
  return index === count - 1 || index % 2 === 1 ? RISING_ROTATION : FALLING_ROTATION;
}

/** Do centro da estrela ao fim do rótulo de largura `label`, na escala `scale`. */
const reachOf = (label: number, scale: number) => (STAR_HALF_WIDTH + STAR_GAP + label) * scale;

/** Distância vertical mínima entre as linhas centrais de dois links para não encostarem. */
export const bandHeight = (scale: number) => (LINK_HEIGHT * scale) / COS_TILT + LINK_CLEARANCE;

/**
 * Distância vertical entre a linha central de um link (giro `upper`, rótulo `upperLabel`) e a do
 * seguinte (giro `lower`, rótulo `lowerLabel`, `step` abaixo e `step · SLOPE` à esquerda), no ponto
 * em que as duas faixas mais se aproximam; `Infinity` se nem se sobrepõem na horizontal. Cada faixa
 * é a linha y = u · tan θ a partir da própria estrela; a distância é linear em u, então basta olhar
 * as pontas do trecho comum: a ponta esquerda da estrela de cima e o fim do mais curto dos dois.
 */
function closestDistance(
  pair: { upper: number; lower: number; upperLabel: number; lowerLabel: number },
  step: number,
  scale: number
): number {
  const dx = step * SLOPE;
  const from = -STAR_HALF_WIDTH * scale;
  const to = Math.min(reachOf(pair.upperLabel, scale), reachOf(pair.lowerLabel, scale) - dx);
  if (to < from) {
    return Number.POSITIVE_INFINITY;
  }
  const at = (u: number) => step + (u + dx) * tan(pair.lower) - u * tan(pair.upper);
  return Math.min(at(from), at(to));
}

/** Menor passo vertical entre dois links vizinhos para não encostarem (ver `closestDistance`). */
function minimumStep(
  pair: { upper: number; lower: number; upperLabel: number; lowerLabel: number },
  scale: number
): number {
  const height = bandHeight(scale);
  const half = STAR_HALF_WIDTH * scale;
  const delta = tan(pair.lower) - tan(pair.upper);
  // Ponta esquerda (u = −half) e ponta direita (u = fim do rótulo de baixo − dx), resolvidas em step.
  const atLeft = (height + half * delta) / (1 + SLOPE * tan(pair.lower));
  const atRight =
    (height - reachOf(pair.lowerLabel, scale) * delta) / (1 + SLOPE * tan(pair.upper));
  // Passo a partir do qual as faixas nem se sobrepõem na horizontal.
  const apart = (reachOf(pair.lowerLabel, scale) + half) / SLOPE;
  return Math.min(Math.max(atLeft, atRight, 0), apart);
}

/** Maior descida da diagonal na escala `scale`: o último link não passa do fundo do quadro. */
function maximumSpan(scale: number): number {
  return FRAME_HEIGHT - FRAME_MARGIN - (LINK_HEIGHT / 2) * scale - LINKS_START.y;
}

/** Link que sobe logo abaixo de um que desce: o único cujo rótulo pesa no passo (ver o topo). */
const isShortened = (rotations: number[], i: number) =>
  i > 0 && rotations[i] === RISING_ROTATION && rotations[i - 1] === FALLING_ROTATION;

type Plan = { scale: number; labels: number[]; steps: number[] };

/**
 * Os passos na escala `scale`, com a largura de cada rótulo (`widths`); `shortLabel` limita os que a
 * regra encurta (`Infinity`: nenhum).
 */
function planFor(
  rotations: number[],
  widths: number[],
  scale: number,
  shortLabel = Number.POSITIVE_INFINITY
): Plan {
  const labels = rotations.map((_, i) =>
    isShortened(rotations, i) ? Math.min(shortLabel, widths[i]) : widths[i]
  );
  const steps = rotations
    .slice(1)
    .map((lower, i) =>
      minimumStep(
        { upper: rotations[i], lower, upperLabel: labels[i], lowerLabel: labels[i + 1] },
        scale
      )
    );
  return { scale, labels, steps };
}

const fits = (plan: Plan) => sum(plan.steps) <= maximumSpan(plan.scale);

/** Busca binária do maior valor em [low, high] para o qual `ok` vale (`ok(low)` já vale). */
function largest(low: number, high: number, ok: (value: number) => boolean): number {
  let a = low;
  let b = high;
  for (let i = 0; i < 40 && b - a > 1e-4; i++) {
    const middle = (a + b) / 2;
    if (ok(middle)) {
      a = middle;
    } else {
      b = middle;
    }
  }
  return a;
}

/** Os passos e as larguras de rótulo, na ordem da regra: descer, diminuir a letra, encurtar. */
function plan(rotations: number[], widths: number[]): Plan {
  // A distância das âncoras do PDF, espalhada (#715).
  const pdfSpan = (LAST_LINK_ANCHOR.y - FIRST_LINK_ANCHOR.y) * LINKS_SPREAD;
  const full = planFor(rotations, widths, 1);
  const span = sum(full.steps);
  if (span <= pdfSpan) {
    // Cabe na distância das âncoras: a sobra se divide na proporção do mínimo.
    return { ...full, steps: full.steps.map((step) => (step * pdfSpan) / span) };
  }
  if (fits(full)) {
    // Passos 15 % maiores (#715), até o fundo do quadro.
    const stretch = Math.min(LINKS_SPREAD, maximumSpan(1) / span);
    return { ...full, steps: full.steps.map((step) => step * stretch) };
  }
  const floor = planFor(rotations, widths, MIN_LINKS_SCALE);
  if (fits(floor)) {
    const scale = largest(MIN_LINKS_SCALE, 1, (s) => fits(planFor(rotations, widths, s)));
    return planFor(rotations, widths, scale);
  }
  if (fits(planFor(rotations, widths, MIN_LINKS_SCALE, LABEL_MIN))) {
    const label = largest(LABEL_MIN, LABEL_MAX, (l) =>
      fits(planFor(rotations, widths, MIN_LINKS_SCALE, l))
    );
    return planFor(rotations, widths, MIN_LINKS_SCALE, label);
  }
  // Acima de `MAX_GUARANTEED_LINKS`: os passos encolhem por igual até o fundo do quadro, e links
  // vizinhos podem encostar.
  const tight = planFor(rotations, widths, MIN_LINKS_SCALE, LABEL_MIN);
  const limit = maximumSpan(MIN_LINKS_SCALE);
  const total = sum(tight.steps);
  return { ...tight, steps: tight.steps.map((step) => (step * limit) / total) };
}

/**
 * A composição dos `count` links da `/contato` no quadro (regra no topo do arquivo). Com os
 * rótulos (`labels`, na ordem), um rótulo mais largo que `LABEL_MAX` (letras largas, #745) conta com
 * a própria largura, até `LABEL_WIDE_MAX`; os outros contam como `LABEL_MAX`, como sem eles.
 */
export function contactLinksLayout(count: number, labels: string[] = []): ContactLinksLayout {
  const total = Math.max(0, Math.floor(count));
  if (total === 0) {
    return { scale: 1, links: [] };
  }
  const rotations = Array.from({ length: total }, (_, i) => linkRotation(i, total));
  const widths = rotations.map((_, i) =>
    Math.min(LABEL_WIDE_MAX, Math.max(LABEL_MAX, labelWidth(labels[i] ?? '') * LABEL_FONT_SIZE))
  );
  const {
    scale,
    labels: reach,
    steps,
  } = total === 1 ? { scale: 1, labels: widths, steps: [] } : plan(rotations, widths);
  // Um link só é o primeiro e o último: fica na âncora do último.
  const start = total === 1 ? LAST_LINK_ANCHOR : LINKS_START;

  let y = start.y;
  const ys = rotations.map((_, i) => {
    if (i > 0) {
      y += steps[i - 1];
    }
    return y;
  });
  const gaps = steps.map((step, i) =>
    closestDistance(
      {
        upper: rotations[i],
        lower: rotations[i + 1],
        upperLabel: reach[i],
        lowerLabel: reach[i + 1],
      },
      step,
      scale
    )
  );
  const links = rotations.map((rotate, i) => {
    const x = start.x + (ys[i] - start.y) * DIAGONAL_X_PER_Y;
    // O rótulo também não passa da borda direita do quadro.
    const toEdge = (FRAME_WIDTH - FRAME_MARGIN - x) / scale - STAR_HALF_WIDTH - STAR_GAP;
    // A área de clique de um link e a do vizinho cabem juntas na menor distância entre eles.
    const room = Math.min(
      gaps[i - 1] ?? Number.POSITIVE_INFINITY,
      gaps[i] ?? Number.POSITIVE_INFINITY
    );
    return {
      x: round(x),
      y: round(ys[i]),
      rotate,
      starRotate: rotate === FALLING_ROTATION ? FALLING_STAR_ROTATION : rotate,
      labelMax: Math.floor(Math.min(reach[i], toEdge)),
      hit: Number.isFinite(room) ? Math.floor(room * COS_TILT - 2) : 1000,
    };
  });
  return { scale: Math.round(scale * 1000) / 1000, links };
}

/**
 * Caracteres de um rótulo: por ponto de código, em NFC, para um acento composto ("o" + U+0301)
 * contar um só, como o admin conta o limite (`siteLabelLength`, #630).
 */
export const labelLength = (label: string) => [...label.normalize('NFC')].length;

/** O −7,5 % do PDF entre as letras do rótulo, em `em`, depois de cada uma (como o CSS). */
const LABEL_LETTER_SPACING = -0.075;

/**
 * Largura de um rótulo em `em` da letra dele (#745): o avanço de cada glifo da Archivo Narrow
 * (`glyphWidth`) com o espaçamento do PDF, em vez da média por caractere, que errava para menos
 * nas letras largas (W, M). Nunca negativa: os acentos soltos (`, ¨, ´, ¸) têm avanço 0, e o
 * espaçamento negativo os deixaria abaixo de zero.
 */
export const labelWidth = (label: string) =>
  Math.max(
    0,
    [...label.normalize('NFC')].reduce(
      (width, char) => width + glyphWidth(char) + LABEL_LETTER_SPACING,
      0
    )
  );

/**
 * Maior largura de rótulo com que a composição conta, em px do quadro na letra do PDF: a de
 * `CONTACT_SITE_LABEL_MAX` (#714; 14 desde a #779) letras "W", a mais larga das letras comuns.
 * Símbolos e pontuação podem ser mais largos ("@", "—", "…", "Æ"): 14 "@" medem 610 px, e o
 * `labelFit` reduz a letra desse rótulo para 0,878; um rótulo de antes do limite, maior, também
 * diminui só a própria letra.
 */
export const LABEL_WIDE_MAX = Math.ceil(
  labelWidth('W'.repeat(CONTACT_SITE_LABEL_MAX)) * LABEL_FONT_SIZE
);
/**
 * Quanto a largura medida pode passar do `labelMax` sem a letra diminuir (ver `labelFit`). Até
 * `LABEL_WIDE_MAX` (563 px desde a #779), 3 % são até 16,9 px a mais de rótulo; com os giros de
 * +5,9° e −7,5°, a distância vertical até o vizinho muda no máximo 16,9 · (tan 7,5° + tan 5,9°) ≈
 * 4,0 px, abaixo dos 12 px de `LINK_CLEARANCE`. O CSS só corta com reticências 8 % depois do
 * `labelMax`.
 */
const LABEL_FIT_TOLERANCE = 1.03;
/** Menor fator da letra de um rótulo longo; além disso, o rótulo é cortado com reticências. */
export const MIN_LABEL_FIT = 0.4;

/**
 * Fator da letra de um rótulo para caber em `labelMax` (px do quadro na letra do PDF), pela
 * largura medida pelos glifos (`labelWidth`, #745). O admin limita todo rótulo de contato
 * (`CONTACT_SITE_LABEL_MAX` do `@gabi/catalog`, #630, #714; 14 desde a #779) para a letra não cair
 * abaixo do piso com o máximo de links, mas um `site.json` de antes do limite pode ter um maior.
 * Exceção medida na #779: a vaga do 1º link, o mais à direita, é limitada pela borda direita do
 * quadro (`toEdge`, 379 px na escala 1), e 14 letras largas só nele ficam abaixo do piso (14 "W":
 * 64,0 % com 2 a 5 links). O dono aceitou por ora (09/12/2026): os links reais ficam acima do
 * piso, e o caso volta a ser pensado se entrarem links novos. O CSS ainda limita a largura e corta
 * com reticências, se a medida errar para menos (um caractere fora da tabela de glifos).
 */
export function labelFit(label: string, labelMax: number): number {
  const estimate = labelWidth(label) * LABEL_FONT_SIZE;
  // Até 3 % além do `labelMax` a letra fica (`LABEL_FIT_TOLERANCE`; o "Email" mede 99 px para os 97
  // de `LABEL_MIN`). Quando diminui, 5 % de folga, como antes da medida por glifo.
  const fit = estimate <= labelMax * LABEL_FIT_TOLERANCE ? 1 : (0.95 * labelMax) / estimate;
  return Math.round(Math.max(MIN_LABEL_FIT, fit) * 1000) / 1000;
}

/**
 * A menor distância vertical entre as linhas centrais de cada par de links vizinhos de uma
 * composição (`Infinity` se o par nem se sobrepõe na horizontal): nada encosta se cada uma for pelo
 * menos `bandHeight(scale)`. Para os testes.
 */
export function closestDistances({ scale, links }: ContactLinksLayout): number[] {
  return links.slice(1).map((lower, i) =>
    closestDistance(
      {
        upper: links[i].rotate,
        lower: lower.rotate,
        upperLabel: links[i].labelMax,
        lowerLabel: lower.labelMax,
      },
      lower.y - links[i].y,
      scale
    )
  );
}

/** Celular (#627): a lista em zigue-zague, com as medidas em `em` da letra dos links. */
const NARROW_WIDTH = 13.4; // largura útil numa tela de 320 px (a mais estreita), em `em`
const NARROW_STAR = 1.224; // largura da estrela
const NARROW_GAP = 0.3; // vão entre a estrela e o rótulo
const NARROW_HEIGHT = 1.164; // altura do link (a estrela)
const NARROW_CLEARANCE = 0.25; // folga mínima entre dois links
const NARROW_ROW_GAP = 0.3; // menor vão entre as linhas da lista
const NARROW_LABEL_MAX = 11.6; // o `max-width: 70vw` do rótulo, na letra de 6vw
const NARROW_LABEL_ROOM = 1.05; // folga sobre a largura do rótulo (`labelWidth`)

/**
 * No celular os links ficam um por linha, os de posição par alinhados à direita, com os mesmos giros
 * do quadro. Um rótulo longo que desce para a direita pode passar por cima do link de baixo; aqui
 * sai, para cada link, quanto ele desce a mais (`em`) para não encostar no de cima, pela largura
 * estimada dos dois rótulos (mesma conta de `closestDistance`, na horizontal da tela).
 */
export function narrowLinkOffsets(labels: string[]): number[] {
  const count = labels.length;
  const widths = labels.map(
    (label) =>
      NARROW_STAR + NARROW_GAP + Math.min(NARROW_LABEL_MAX, labelWidth(label) * NARROW_LABEL_ROOM)
  );
  // Centro da estrela de cada link: à esquerda (posição ímpar) ou alinhado à direita (par).
  const left = widths.map((width, i) => (i % 2 === 1 ? NARROW_WIDTH - width : 0));
  const rotations = labels.map((_, i) => linkRotation(i, count));
  const pitch = NARROW_HEIGHT + NARROW_ROW_GAP;
  const needed = (NARROW_HEIGHT + NARROW_CLEARANCE) / COS_TILT;
  return labels.map((_, i) => {
    if (i === 0) {
      return 0;
    }
    const from = Math.max(left[i - 1], left[i]);
    const to = Math.min(left[i - 1] + widths[i - 1], left[i] + widths[i]);
    if (to <= from) {
      return 0;
    }
    const upperStar = left[i - 1] + NARROW_STAR / 2;
    const lowerStar = left[i] + NARROW_STAR / 2;
    const at = (x: number) =>
      pitch + (x - lowerStar) * tan(rotations[i]) - (x - upperStar) * tan(rotations[i - 1]);
    const closest = Math.min(at(from), at(to));
    return Math.round(Math.max(0, needed - closest) * 100) / 100;
  });
}
