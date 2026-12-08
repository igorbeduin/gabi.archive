import { SPARKLE_GLINT_COLOR } from './sparkles.ts';

/**
 * O desenho e o movimento dos brilhinhos (#701), comuns ao site (`apps/web/src/lib/pixel-trail.ts`)
 * e à prévia do admin (#770, `apps/admin/src/lib/sparkles-preview.ts`): a mesma estrela de quatro
 * pontas, a mesma física e a mesma cintilação. Sem DOM: quem chama passa o contexto do canvas.
 */

export type TrailEmitMode = 'fall' | 'pop';

/**
 * Movimento das estrelas, em px por quadro de 60 fps (o passo escala com o tempo real entre
 * quadros, então telas de 120 Hz não aceleram). A #701 deixou tudo mais devagar: as velocidades
 * caíram à metade e a gravidade de 0,045 para 0,02; a vida subiu de 0,55–1,25 s para 0,9–1,6 s,
 * para a estrela lenta ainda aparecer; a cintilação caiu de 18 para 9 rad/s. O tamanho é da
 * configuração (`sparkleRadius`, #770). Valores anteriores em `apps/web/tests/unit/pixel-trail.test.ts`.
 */
export const PIXEL_TRAIL_MOTION = {
  /** Aceleração para baixo (px/quadro²). Era 0,045. */
  gravity: 0.02,
  /** Rastro (`fall`): espalhamento horizontal total (px/quadro). Era 0,9. */
  fallSpreadX: 0.45,
  /** Rastro: queda inicial mínima e faixa aleatória (px/quadro). Eram 0,6 e 1,8. */
  fallVyMin: 0.3,
  fallVyRange: 0.9,
  /** Explosão (`pop`): espalhamento horizontal total (px/quadro). Era 2,4. */
  popSpreadX: 1.2,
  /** Explosão: empurrão do viés lateral, mínimo e faixa (px/quadro). Eram 1,2 e 1,4. */
  popBiasMin: 0.6,
  popBiasRange: 0.7,
  /** Explosão: pulo inicial para cima, mínimo e faixa (px/quadro). Eram 2,2 e 2,8. */
  popVyMin: 1.1,
  popVyRange: 1.4,
  /** Vida em segundos: mínimo e faixa aleatória. Eram 0,55 e 0,7. */
  lifeMin: 0.9,
  lifeRange: 0.7,
  /** Cintilação (rad/s da vida). Era 18. */
  twinkleRate: 9,
} as const;

/** Raio interno da estrela de quatro pontas, em fração do externo (lados côncavos). */
export const FOUR_POINT_STAR_INNER_RATIO = 0.36;

export type TrailParticle = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Raio externo da estrela (px). */
  radius: number;
  life: number;
  maxLife: number;
};

/** O subconjunto do contexto 2D que o desenho da estrela usa. */
export type StarPathContext = {
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  closePath(): void;
};

/** O subconjunto do contexto 2D que a pintura de uma estrela usa. */
export type SparkleContext = StarPathContext & {
  fillStyle: unknown;
  beginPath(): void;
  fill(): void;
  createLinearGradient(
    x0: number,
    y0: number,
    x1: number,
    y1: number
  ): { addColorStop(offset: number, color: string): void };
};

/**
 * Contorno de uma estrela de quatro pontas centrada em (x, y): pontas no alto, à direita, embaixo
 * e à esquerda, e os cantos internos nas diagonais (8 vértices). Quem chama abre e preenche o path.
 */
export function traceFourPointStar(
  ctx: StarPathContext,
  x: number,
  y: number,
  radius: number
): void {
  const inner = radius * FOUR_POINT_STAR_INNER_RATIO * Math.SQRT1_2;
  ctx.moveTo(x, y - radius);
  ctx.lineTo(x + inner, y - inner);
  ctx.lineTo(x + radius, y);
  ctx.lineTo(x + inner, y + inner);
  ctx.lineTo(x, y + radius);
  ctx.lineTo(x - inner, y + inner);
  ctx.lineTo(x - radius, y);
  ctx.lineTo(x - inner, y - inner);
  ctx.closePath();
}

/**
 * Pinta uma estrela: numa cor só (`color`) ou, com `gradient`, num gradiente diagonal pelas cores
 * na ordem (claro no alto à esquerda) e um brilho branco pequeno no miolo, como o prata do
 * protótipo (#770). O `globalAlpha` é de quem chama.
 */
export function paintSparkle(
  ctx: SparkleContext,
  star: { x: number; y: number; radius: number },
  fill: { color: string } | { gradient: readonly string[] }
): void {
  const { x, y, radius: r } = star;
  if ('color' in fill) {
    ctx.fillStyle = fill.color;
    ctx.beginPath();
    traceFourPointStar(ctx, x, y, r);
    ctx.fill();
    return;
  }
  const g = ctx.createLinearGradient(x - r, y - r, x + r, y + r);
  const last = Math.max(1, fill.gradient.length - 1);
  fill.gradient.forEach((color, i) => {
    g.addColorStop(i / last, color);
  });
  ctx.fillStyle = g;
  ctx.beginPath();
  traceFourPointStar(ctx, x, y, r);
  ctx.fill();
  ctx.fillStyle = SPARKLE_GLINT_COLOR;
  ctx.beginPath();
  traceFourPointStar(ctx, x - r * 0.08, y - r * 0.08, r * 0.38);
  ctx.fill();
}

/**
 * Avança uma estrela `frames` quadros de 60 fps (fração quando a tela é mais rápida). Devolve
 * `false` quando a vida acabou.
 */
export function stepTrailParticle(p: TrailParticle, frames: number): boolean {
  p.life -= frames / 60;
  if (p.life <= 0) {
    return false;
  }
  p.vy += PIXEL_TRAIL_MOTION.gravity * frames;
  p.x += p.vx * frames;
  p.y += p.vy * frames;
  return true;
}

/** Opacidade da estrela: some com a vida e cintila devagar. */
export function trailParticleAlpha(p: TrailParticle): number {
  const t = p.life / p.maxLife;
  const twinkle = 0.55 + 0.45 * Math.abs(Math.sin(p.life * PIXEL_TRAIL_MOTION.twinkleRate));
  return Math.max(0, Math.min(1, t * twinkle));
}

/** Velocidade inicial (px/quadro) de uma estrela do rastro ou da explosão. */
export function initialTrailVelocity(
  mode: TrailEmitMode,
  biasX: number,
  random: () => number = Math.random
): { vx: number; vy: number } {
  const m = PIXEL_TRAIL_MOTION;
  if (mode === 'pop') {
    // Sai do ponto com impulso para cima + espalhamento; a gravidade assume depois.
    return {
      vx: (random() - 0.5) * m.popSpreadX + biasX * (m.popBiasMin + random() * m.popBiasRange),
      vy: -(m.popVyMin + random() * m.popVyRange),
    };
  }
  return {
    vx: (random() - 0.5) * m.fallSpreadX,
    vy: m.fallVyMin + random() * m.fallVyRange,
  };
}

/**
 * Uma estrela nova em (x, y), com a vida, a velocidade e o espalhamento do ponto de saída do modo
 * (o rastro espalha menos que a explosão). O raio vem de fora (`sparkleRadius`).
 */
export function spawnTrailParticle(
  x: number,
  y: number,
  radius: number,
  mode: TrailEmitMode,
  biasX: number,
  random: () => number = Math.random
): TrailParticle {
  const m = PIXEL_TRAIL_MOTION;
  const maxLife = m.lifeMin + random() * m.lifeRange;
  const { vx, vy } = initialTrailVelocity(mode, biasX, random);
  return {
    x: x + (random() - 0.5) * (mode === 'pop' ? 18 : 10),
    y: y + (random() - 0.5) * (mode === 'pop' ? 14 : 8),
    vx,
    vy,
    radius,
    life: maxLife,
    maxLife,
  };
}
