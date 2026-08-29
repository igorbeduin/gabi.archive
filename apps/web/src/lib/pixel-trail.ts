/**
 * Rastro de pixels/brilhos (mouse global + emissões pontuais, ex.: chaveiro).
 * Retorna handle com `dispose` e `emitFromElement`.
 */

import { homePerfMark, homePerfRecord, isHomePerfEnabled } from './home-perf';

export type TrailEmitMode = 'fall' | 'pop';

/**
 * Default mouse-trail density knobs (PixelTrailLayer uses these as-is).
 * Tuned denser than the original 1 / 16px / 28ms so trails read thicker.
 */
export const PIXEL_TRAIL_DEFAULTS = {
  /** Particles per pointermove spawn (after distance + time throttle). */
  density: 3,
  /** Min pointer travel (px) between mouse spawns. */
  minDistance: 8,
  /** Min ms between mouse spawns. */
  pointerThrottleMs: 18,
  /** Default burst size for `emitFromElement` when `count` is omitted. */
  emitCount: 16,
} as const;

/**
 * Shared scroll-gesture burst (chaveiro swing + RotateOnScroll spin).
 * Same look/colors via the global trail palette.
 */
export const PIXEL_TRAIL_SCROLL_BURST = {
  mode: 'pop' as const,
  count: 16,
} as const;

/**
 * Degrees of accumulated |rotation| between PixelTrail bursts on
 * RotateOnScroll targets with `data-rotate-pixel-trail`.
 */
export const ROTATE_PIXEL_TRAIL_EVERY_DEG = 6;

export type PixelTrailOptions = {
  container: HTMLElement;
  /** Cores das partículas (padrão: as cores do menu/rodapé da Home). */
  colors?: readonly string[];
  /** Partículas por evento de movimento do mouse (após throttle). */
  density?: number;
  /** Distância mínima do ponteiro (px) entre spawns. */
  minDistance?: number;
  /** Min ms between mouse spawns. */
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

type Particle = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  life: number;
  maxLife: number;
  sparkle: boolean;
};

// Mesmas cores dos rótulos do menu na Home (About / Archive / Colagens /
// Branding / Trabalhos / Contato) — ver `defaultHomeNavItems` em `src/lib/home-nav.ts`.
const DEFAULT_COLORS = [
  '#f795e6', // About me
  '#3795f0', // Archive
  '#ffb07c', // Colagens
  '#f8e68a', // Branding
  '#92e8a9', // Trabalhos
  '#4bf0f6', // Contato
] as const;

let activeTrail: PixelTrailHandle | null = null;

/** Handle ativo (camada global). Usado pela Home para emitir no chaveiro. */
export function getPixelTrail(): PixelTrailHandle | null {
  return activeTrail;
}

export function createPixelTrail(options: PixelTrailOptions): PixelTrailHandle {
  const {
    container,
    colors = DEFAULT_COLORS,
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

  const particles: Particle[] = [];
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

  const pickColor = () => colors[Math.floor(Math.random() * colors.length)] ?? '#ffffff';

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
    rafId = requestAnimationFrame(tick);
  };

  const spawnLocal = (x: number, y: number, count: number, mode: TrailEmitMode, biasX: number) => {
    for (let i = 0; i < count; i++) {
      const sparkle = Math.random() < 0.28;
      const maxLife = 0.55 + Math.random() * 0.7;

      let vx: number;
      let vy: number;

      if (mode === 'pop') {
        // Sai do ponto com impulso para cima + espalhamento; gravidade assume depois.
        const outward = (Math.random() - 0.5) * 2.4 + biasX * (1.2 + Math.random() * 1.4);
        vx = outward;
        vy = -(2.2 + Math.random() * 2.8);
      } else {
        vx = (Math.random() - 0.5) * 0.9;
        vy = 0.6 + Math.random() * 1.8;
      }

      particles.push({
        x: x + (Math.random() - 0.5) * (mode === 'pop' ? 18 : 10),
        y: y + (Math.random() - 0.5) * (mode === 'pop' ? 14 : 8),
        vx,
        vy,
        size: sparkle ? 1 + Math.random() * 2 : 2 + Math.random() * 3,
        color: pickColor(),
        life: maxLife,
        maxLife,
        sparkle,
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
    ctx.clearRect(0, 0, width, height);

    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      if (!p) {
        continue;
      }

      p.life -= 1 / 60;
      if (p.life <= 0) {
        particles.splice(i, 1);
        continue;
      }

      p.vy += 0.045;
      p.x += p.vx;
      p.y += p.vy;

      const t = p.life / p.maxLife;
      const alpha = p.sparkle ? 0.35 + 0.65 * Math.abs(Math.sin(p.life * 18)) * t : t;

      ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
      ctx.fillStyle = p.color;

      if (p.sparkle) {
        const half = p.size;
        ctx.fillRect(p.x - half, p.y - 0.5, half * 2, 1);
        ctx.fillRect(p.x - 0.5, p.y - half, 1, half * 2);
      } else {
        const s = Math.max(1, Math.round(p.size));
        ctx.fillRect(Math.round(p.x), Math.round(p.y), s, s);
      }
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
