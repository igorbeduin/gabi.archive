/**
 * Brilhinhos do site: o rastro do cursor (camada global) e as explosões pontuais do scroll da Home
 * (chaveiro e estrelinha). Desde a #701, todo brilhinho é uma estrela de quatro pontas, mais devagar
 * e em menor quantidade que o rastro de pixels coloridos de antes. Desde a #770, a cor e o tamanho
 * vêm do `site.json` (`sparkles`, editado no admin): sem configuração, o rosa misturado (a cor do
 * About, `--pixel-trail-color` da camada, e a cada 4 estrelas a 4ª 2,5× maior). A estrela e o
 * movimento moram em `@gabi/catalog` (`sparkle-motion.ts`), que a prévia do admin também usa.
 * Retorna handle com `dispose` e `emitFromElement`.
 */

// Subpaths de módulos folha, sem o barrel nem o zod no JS do cliente (#561).
import {
  paintSparkle,
  spawnTrailParticle,
  stepTrailParticle,
  type TrailEmitMode,
  type TrailParticle,
  trailParticleAlpha,
} from '@gabi/catalog/sparkle-motion';
import {
  type Sparkles,
  sparkleColor,
  sparkleFill,
  sparkleRadius,
  sparklesFromAttribute,
} from '@gabi/catalog/sparkles';
import { homePerfMark, homePerfRecord, isHomePerfEnabled } from './home-perf';

export {
  FOUR_POINT_STAR_INNER_RATIO,
  initialTrailVelocity,
  PIXEL_TRAIL_MOTION,
  stepTrailParticle,
  type TrailEmitMode,
  type TrailParticle,
  traceFourPointStar,
  trailParticleAlpha,
} from '@gabi/catalog/sparkle-motion';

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
  /** Cor das estrelas sem a lista de cores da configuração (padrão: `--pixel-trail-color` da camada). */
  color?: string;
  /**
   * Cores e tamanhos (#770); sem eles, os do `data-sparkles` da camada, validados de novo aqui
   * (`sparklesFromAttribute`: JSON quebrado ou valor inválido caem no rosa misturado).
   */
  sparkles?: Sparkles;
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
    sparkles = sparklesFromAttribute(container.dataset.sparkles),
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

  /** Cada estrela leva a sua cor (sorteada da lista) ou, com gradiente, nenhuma. */
  const particles: (TrailParticle & { color: string })[] = [];
  /** Estrelas nascidas desde a criação: a mistura conta por aqui (a 4ª, a 8ª…). */
  let spawned = 0;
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
    for (let i = 0; i < count; i++) {
      spawned += 1;
      const radius = sparkleRadius(sparkles, spawned);
      particles.push({
        ...spawnTrailParticle(x, y, radius, mode, biasX),
        color: sparkleColor(sparkles, color),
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
      paintSparkle(ctx, p, sparkleFill(sparkles, color, p.color));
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
