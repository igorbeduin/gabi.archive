/**
 * Brilhinhos do site: o rastro do cursor (camada global) e as explosões pontuais do scroll da Home
 * (chaveiro e estrelinha). Desde a #701, todo brilhinho é uma estrela de quatro pontas no rosa do
 * conjunto (a cor do About, `$color-pink`, #748, lida da camada em `--pixel-trail-color`), mais
 * devagar e em menor quantidade que o rastro de pixels coloridos de antes.
 * Retorna handle com `dispose` e `emitFromElement`.
 */

import { homePerfMark, homePerfRecord, isHomePerfEnabled } from './home-perf';

export type TrailEmitMode = 'fall' | 'pop';

/**
 * Quantidade do rastro do cursor (o PixelTrailLayer usa como está). A #701 reduziu: antes eram
 * 3 partículas a cada 8 px e 18 ms (até ~167 por segundo); agora 1 estrela a cada 12 px e 32 ms
 * (até ~31 por segundo).
 */
export const PIXEL_TRAIL_DEFAULTS = {
  /** Estrelas por spawn do `pointermove` (depois do limite de distância e de tempo). Era 3. */
  density: 1,
  /** Distância mínima do ponteiro (px) entre spawns. Era 8. */
  minDistance: 12,
  /** Intervalo mínimo (ms) entre spawns. Era 18. */
  pointerThrottleMs: 32,
  /** Tamanho padrão da explosão do `emitFromElement` sem `count`. Era 16. */
  emitCount: 6,
} as const;

/**
 * Explosão do gesto de scroll (balanço do chaveiro e giro do RotateOnScroll), com a mesma estrela
 * do rastro. Era 16 partículas por explosão até a #701.
 */
export const PIXEL_TRAIL_SCROLL_BURST = {
  mode: 'pop' as const,
  count: 6,
} as const;

/**
 * Movimento das estrelas, em px por quadro de 60 fps (o passo escala com o tempo real entre
 * quadros, então telas de 120 Hz não aceleram). A #701 deixou tudo mais devagar: as velocidades
 * caíram à metade e a gravidade de 0,045 para 0,02; a vida subiu de 0,55–1,25 s para 0,9–1,6 s,
 * para a estrela lenta ainda aparecer; a cintilação caiu de 18 para 9 rad/s.
 * Valores anteriores em `apps/web/tests/unit/pixel-trail.test.ts`.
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
  /** Raio externo da estrela (px): mínimo e faixa aleatória. */
  radiusMin: 3,
  radiusRange: 3,
} as const;

/** Raio interno da estrela de quatro pontas, em fração do externo (lados côncavos). */
export const FOUR_POINT_STAR_INNER_RATIO = 0.36;

/**
 * Rosa do conjunto se a camada não tiver `--pixel-trail-color` (o padrão do token de rosa; o
 * teste unitário compara com o token). Com a camada, vale a cor do About do `site.json` (#748).
 */
export const PIXEL_TRAIL_FALLBACK_COLOR = '#ffc6f7';

/**
 * Degrees of accumulated |rotation| between PixelTrail bursts on
 * RotateOnScroll targets with `data-rotate-pixel-trail`.
 */
export const ROTATE_PIXEL_TRAIL_EVERY_DEG = 6;

export type PixelTrailOptions = {
  container: HTMLElement;
  /** Cor das estrelas (padrão: `--pixel-trail-color` da camada, o rosa do conjunto). */
  color?: string;
  /** Estrelas por evento de movimento do mouse (após throttle). */
  density?: number;
  /** Distância mínima do ponteiro (px) entre spawns. */
  minDistance?: number;
  /** Intervalo mínimo (ms) entre spawns do mouse. */
  pointerThrottleMs?: number;
};

export type EmitFromElementOptions = {
  /** Quantidade de partículas neste burst. */
  count?: number;
  /**
   * `fall` — cai como o rastro do mouse.
   * `pop` — sai do elemento com pulinho inicial, depois a gravidade puxa.
   */
  mode?: TrailEmitMode;
  /** Viés horizontal: -1 esquerda, 0 neutro, 1 direita. */
  biasX?: number;
};

export type PixelTrailHandle = {
  dispose: () => void;
  emitFromElement: (element: Element, options?: EmitFromElementOptions) => void;
};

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
type StarPathContext = Pick<CanvasRenderingContext2D, 'moveTo' | 'lineTo' | 'closePath'>;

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

/** A cor das estrelas: `--pixel-trail-color` da camada, ou o rosa do conjunto. */
export function resolveTrailColor(container: Element): string {
  return (
    getComputedStyle(container).getPropertyValue('--pixel-trail-color').trim() ||
    PIXEL_TRAIL_FALLBACK_COLOR
  );
}

let activeTrail: PixelTrailHandle | null = null;

/** Handle ativo (camada global). Usado pela Home para emitir no chaveiro. */
export function getPixelTrail(): PixelTrailHandle | null {
  return activeTrail;
}

export function createPixelTrail(options: PixelTrailOptions): PixelTrailHandle {
  const {
    container,
    color = resolveTrailColor(container),
    density = PIXEL_TRAIL_DEFAULTS.density,
    minDistance = PIXEL_TRAIL_DEFAULTS.minDistance,
    pointerThrottleMs = PIXEL_TRAIL_DEFAULTS.pointerThrottleMs,
  } = options;
  const perfOn = isHomePerfEnabled();
  if (perfOn) {
    homePerfMark('pixel-trail:create:start');
  }

  const canvas = document.createElement('canvas');
  canvas.className = 'pixel-trail-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  // Inline: garante que a camada nunca capture wheel/pointer (estilo pode atrasar).
  canvas.style.pointerEvents = 'none';
  container.appendChild(canvas);

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    canvas.remove();
    const noop: PixelTrailHandle = {
      dispose: () => undefined,
      emitFromElement: () => undefined,
    };
    return noop;
  }

  const particles: TrailParticle[] = [];
  let width = 0;
  let height = 0;
  let dpr = 1;
  let rafId = 0;
  let loopRunning = false;
  let lastX = Number.NaN;
  let lastY = Number.NaN;
  let lastSpawn = 0;
  let disposed = false;
  let frameBudgetSamples = 0;
  let frameBudgetTotalMs = 0;
  let lastFrameTs = 0;
  /** Carimbo do quadro anterior do laço em curso (0 = primeiro quadro depois de parado). */
  let prevTickTs = 0;

  const resize = () => {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = container.getBoundingClientRect();
    width = rect.width;
    height = rect.height;
    canvas.width = Math.max(1, Math.floor(width * dpr));
    canvas.height = Math.max(1, Math.floor(height * dpr));
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };

  const stopLoop = () => {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    loopRunning = false;
  };

  const startLoop = () => {
    if (disposed || loopRunning) {
      return;
    }
    loopRunning = true;
    prevTickTs = 0;
    rafId = requestAnimationFrame(tick);
  };

  const spawnLocal = (x: number, y: number, count: number, mode: TrailEmitMode, biasX: number) => {
    const m = PIXEL_TRAIL_MOTION;
    for (let i = 0; i < count; i++) {
      const maxLife = m.lifeMin + Math.random() * m.lifeRange;
      const { vx, vy } = initialTrailVelocity(mode, biasX);
      particles.push({
        x: x + (Math.random() - 0.5) * (mode === 'pop' ? 18 : 10),
        y: y + (Math.random() - 0.5) * (mode === 'pop' ? 14 : 8),
        vx,
        vy,
        radius: m.radiusMin + Math.random() * m.radiusRange,
        life: maxLife,
        maxLife,
      });
    }
    if (particles.length > 0) {
      startLoop();
    }
  };

  const spawnAtClient = (clientX: number, clientY: number, count = density) => {
    const rect = container.getBoundingClientRect();
    spawnLocal(clientX - rect.left, clientY - rect.top, count, 'fall', 0);
  };

  const emitFromElement = (element: Element, emitOptions: EmitFromElementOptions = {}) => {
    if (disposed) {
      return;
    }
    const elRect = element.getBoundingClientRect();
    const containerRect = container.getBoundingClientRect();
    const x = elRect.left - containerRect.left + elRect.width * 0.5;
    // Emite perto do topo do chaveiro (onde a argola “pende”).
    const y = elRect.top - containerRect.top + elRect.height * 0.2;
    spawnLocal(
      x,
      y,
      emitOptions.count ?? PIXEL_TRAIL_DEFAULTS.emitCount,
      emitOptions.mode ?? 'pop',
      emitOptions.biasX ?? 0
    );
  };

  const onPointerMove = (event: PointerEvent) => {
    if (disposed) {
      return;
    }
    const now = performance.now();
    if (now - lastSpawn < pointerThrottleMs) {
      return;
    }

    if (!Number.isNaN(lastX)) {
      const dx = event.clientX - lastX;
      const dy = event.clientY - lastY;
      if (dx * dx + dy * dy < minDistance * minDistance) {
        return;
      }
    }

    lastX = event.clientX;
    lastY = event.clientY;
    lastSpawn = now;
    spawnAtClient(event.clientX, event.clientY);
  };

  const tick = (ts: number) => {
    if (disposed) {
      loopRunning = false;
      rafId = 0;
      return;
    }
    const frameStart = perfOn ? performance.now() : 0;
    // Passo em quadros de 60 fps pelo tempo real; limitado a 3 para uma aba que volta do fundo.
    const frames = prevTickTs > 0 ? Math.min(3, Math.max(0, (ts - prevTickTs) / (1000 / 60))) : 1;
    prevTickTs = ts;
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = color;

    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      if (!p) {
        continue;
      }
      if (!stepTrailParticle(p, frames)) {
        particles.splice(i, 1);
        continue;
      }

      ctx.globalAlpha = trailParticleAlpha(p);
      ctx.beginPath();
      traceFourPointStar(ctx, p.x, p.y, p.radius);
      ctx.fill();
    }

    ctx.globalAlpha = 1;

    if (perfOn && frameBudgetSamples < 120) {
      frameBudgetTotalMs += performance.now() - frameStart;
      frameBudgetSamples += 1;
      if (frameBudgetSamples === 120) {
        homePerfRecord('pixel-trail:avg-frame', frameBudgetTotalMs / frameBudgetSamples, {
          samples: frameBudgetSamples,
          idle: particles.length === 0,
        });
      }
    } else if (perfOn && lastFrameTs > 0 && ts - lastFrameTs > 50) {
      // Idle pauses leave gaps — expected with on-demand rAF.
    }
    lastFrameTs = ts;

    if (particles.length === 0) {
      // Final clear already done; stop until the next spawn.
      loopRunning = false;
      rafId = 0;
      return;
    }

    rafId = requestAnimationFrame(tick);
  };

  resize();
  window.addEventListener('resize', resize);
  // Camada tem pointer-events: none — ouve o documento inteiro.
  window.addEventListener('pointermove', onPointerMove, { passive: true });
  // No boot rAF — loop starts on first spawn (pointermove / emitFromElement).

  const handle: PixelTrailHandle = {
    emitFromElement,
    dispose: () => {
      disposed = true;
      stopLoop();
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', onPointerMove);
      particles.length = 0;
      canvas.remove();
      if (activeTrail === handle) {
        activeTrail = null;
      }
    },
  };

  activeTrail = handle;
  if (perfOn) {
    homePerfMark('pixel-trail:create:end');
    homePerfRecord('pixel-trail:create', 0, { note: 'idle-paused rAF loop' });
  }
  return handle;
}
