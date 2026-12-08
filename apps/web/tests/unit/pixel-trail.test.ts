import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createPixelTrail,
  FOUR_POINT_STAR_INNER_RATIO,
  initialTrailVelocity,
  PIXEL_TRAIL_DEFAULTS,
  PIXEL_TRAIL_FALLBACK_COLOR,
  PIXEL_TRAIL_MOTION,
  PIXEL_TRAIL_SCROLL_BURST,
  ROTATE_PIXEL_TRAIL_EVERY_DEG,
  stepTrailParticle,
  type TrailParticle,
  traceFourPointStar,
} from '../../src/lib/pixel-trail';

/**
 * Valores do rastro antes da #701 (pixels coloridos e cruzinhas), para provar que a estrela rosa
 * ficou mais devagar e em menor quantidade.
 */
const BEFORE_701 = {
  density: 3,
  minDistance: 8,
  pointerThrottleMs: 18,
  emitCount: 16,
  scrollBurstCount: 16,
  gravity: 0.045,
  fallSpreadX: 0.9,
  fallVyMin: 0.6,
  fallVyRange: 1.8,
  popSpreadX: 2.4,
  popBiasMin: 1.2,
  popBiasRange: 1.4,
  popVyMin: 2.2,
  popVyRange: 2.8,
  twinkleRate: 18,
} as const;

/** Caminho percorrido (px) em 1 s (60 quadros) com velocidade inicial (vx, vy) e uma gravidade. */
function pathInOneSecond(vx: number, vy: number, gravity: number): number {
  let path = 0;
  let v = vy;
  for (let i = 0; i < 60; i++) {
    v += gravity;
    path += Math.hypot(vx, v);
  }
  return path;
}

describe('quantidade de brilhinhos (#701)', () => {
  it('o rastro do cursor solta 1 estrela a cada 12 px e 32 ms (antes 3 a cada 8 px e 18 ms)', () => {
    expect(PIXEL_TRAIL_DEFAULTS.density).toBe(1);
    expect(PIXEL_TRAIL_DEFAULTS.minDistance).toBe(12);
    expect(PIXEL_TRAIL_DEFAULTS.pointerThrottleMs).toBe(32);
    expect(PIXEL_TRAIL_DEFAULTS.emitCount).toBe(6);

    const perSecond = (d: { density: number; pointerThrottleMs: number }) =>
      (d.density * 1000) / d.pointerThrottleMs;
    expect(perSecond(PIXEL_TRAIL_DEFAULTS)).toBeLessThan(perSecond(BEFORE_701) / 4);
    expect(PIXEL_TRAIL_DEFAULTS.minDistance).toBeGreaterThan(BEFORE_701.minDistance);
  });

  it('a explosão do scroll (chaveiro e RotateOnScroll) solta 6 estrelas (antes 16)', () => {
    expect(PIXEL_TRAIL_SCROLL_BURST.mode).toBe('pop');
    expect(PIXEL_TRAIL_SCROLL_BURST.count).toBe(6);
    expect(PIXEL_TRAIL_SCROLL_BURST.count).toBeLessThan(BEFORE_701.scrollBurstCount);
    expect(ROTATE_PIXEL_TRAIL_EVERY_DEG).toBe(6);
  });
});

describe('velocidade dos brilhinhos (#701)', () => {
  it('velocidades à metade e gravidade de 0,045 para 0,02 px/quadro²', () => {
    const m = PIXEL_TRAIL_MOTION;
    expect(m.gravity).toBe(0.02);
    expect(m.gravity).toBeLessThan(BEFORE_701.gravity);
    for (const key of [
      'fallSpreadX',
      'fallVyMin',
      'fallVyRange',
      'popSpreadX',
      'popBiasMin',
      'popBiasRange',
      'popVyMin',
      'popVyRange',
      'twinkleRate',
    ] as const) {
      expect(m[key], key).toBe(BEFORE_701[key] / 2);
    }
  });

  it('em 1 s a estrela percorre bem menos caminho que antes, no rastro e na explosão', () => {
    const m = PIXEL_TRAIL_MOTION;
    // Pior caso (velocidade máxima) de cada modo, antes e agora.
    const fallBefore = pathInOneSecond(
      BEFORE_701.fallSpreadX / 2,
      BEFORE_701.fallVyMin + BEFORE_701.fallVyRange,
      BEFORE_701.gravity
    );
    const fallNow = pathInOneSecond(m.fallSpreadX / 2, m.fallVyMin + m.fallVyRange, m.gravity);
    expect(fallNow).toBeLessThan(fallBefore * 0.5);

    const popBefore = pathInOneSecond(
      BEFORE_701.popSpreadX / 2 + BEFORE_701.popBiasMin + BEFORE_701.popBiasRange,
      -(BEFORE_701.popVyMin + BEFORE_701.popVyRange),
      BEFORE_701.gravity
    );
    const popNow = pathInOneSecond(
      m.popSpreadX / 2 + m.popBiasMin + m.popBiasRange,
      -(m.popVyMin + m.popVyRange),
      m.gravity
    );
    // Pior caso: rastro 228 → 109 px; explosão 317 → 161 px.
    expect(popNow).toBeLessThan(popBefore * 0.55);
  });

  it('initialTrailVelocity fica dentro das faixas novas', () => {
    expect(initialTrailVelocity('fall', 0, () => 1)).toEqual({
      vx: 0.5 * PIXEL_TRAIL_MOTION.fallSpreadX,
      vy: PIXEL_TRAIL_MOTION.fallVyMin + PIXEL_TRAIL_MOTION.fallVyRange,
    });
    const pop = initialTrailVelocity('pop', 1, () => 0);
    expect(pop.vy).toBe(-PIXEL_TRAIL_MOTION.popVyMin);
    expect(pop.vx).toBeCloseTo(
      -0.5 * PIXEL_TRAIL_MOTION.popSpreadX + PIXEL_TRAIL_MOTION.popBiasMin
    );
  });

  it('o passo segue o tempo real: dois meios quadros andam o mesmo que um quadro', () => {
    const make = (): TrailParticle => ({
      x: 0,
      y: 0,
      vx: 1,
      vy: 0,
      radius: 4,
      life: 1,
      maxLife: 1,
    });
    const whole = make();
    const halves = make();
    stepTrailParticle(whole, 1);
    stepTrailParticle(halves, 0.5);
    stepTrailParticle(halves, 0.5);
    expect(halves.x).toBeCloseTo(whole.x);
    expect(halves.life).toBeCloseTo(whole.life);
    expect(halves.y).toBeGreaterThan(0);
    expect(stepTrailParticle({ ...make(), life: 0.01 }, 1)).toBe(false);
  });
});

describe('estrela rosa de quatro pontas (#701)', () => {
  it('traceFourPointStar desenha 4 pontas nos eixos e 4 cantos internos nas diagonais', () => {
    const points: [number, number][] = [];
    const ctx = {
      moveTo: (x: number, y: number) => points.push([x, y]),
      lineTo: (x: number, y: number) => points.push([x, y]),
      closePath: vi.fn(),
    };
    traceFourPointStar(ctx, 10, 20, 5);

    expect(points).toHaveLength(8);
    expect(ctx.closePath).toHaveBeenCalledTimes(1);
    const rel = points.map(([x, y]) => [x - 10, y - 20]);
    const tips = rel.filter((_, i) => i % 2 === 0);
    expect(tips).toEqual([
      [0, -5],
      [5, 0],
      [0, 5],
      [-5, 0],
    ]);
    for (const [x, y] of rel.filter((_, i) => i % 2 === 1)) {
      expect(Math.abs(Math.abs(x) - Math.abs(y))).toBeLessThan(1e-9);
      expect(Math.hypot(x, y)).toBeCloseTo(5 * FOUR_POINT_STAR_INNER_RATIO);
    }
  });

  it('a cor de reserva é o $color-bg-pink do conjunto', () => {
    const scss = readFileSync(
      join(import.meta.dirname, '../../../../packages/styles/_variables.scss'),
      'utf8'
    );
    const token = scss.match(/^\$color-bg-pink:\s*(#[0-9a-fA-F]{6});/m)?.[1]?.toLowerCase();
    expect(token).toBe(PIXEL_TRAIL_FALLBACK_COLOR);
  });

  it('a camada passa a cor do About para o canvas em --pixel-trail-color (#748)', () => {
    const astro = readFileSync(
      join(import.meta.dirname, '../../src/components/ui/PixelTrailLayer/PixelTrailLayer.astro'),
      'utf8'
    );
    // O rosa do conjunto em tempo de execução: a cor do About do `site.json` (#748).
    expect(astro).toContain('--pixel-trail-color: #{$color-pink};');
  });

  it('cada estrela sai em um único fill da cor de --pixel-trail-color, sem fillRect', () => {
    const container = document.createElement('div');
    // Cor diferente da reserva: prova que a variável da camada é lida.
    container.style.setProperty('--pixel-trail-color', '#123456');
    document.body.appendChild(container);
    const fills: string[] = [];
    const ctx = {
      setTransform: vi.fn(),
      clearRect: vi.fn(),
      fillRect: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      closePath: vi.fn(),
      fill: vi.fn(() => fills.push(ctx.fillStyle)),
      globalAlpha: 1,
      fillStyle: '',
    };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      ctx as unknown as CanvasRenderingContext2D
    );
    let frame: FrameRequestCallback | undefined;
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      frame = cb;
      return 1;
    });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => undefined);

    const handle = createPixelTrail({ container });
    handle.emitFromElement(container, { count: 4 });
    frame?.(16);

    expect(ctx.fillRect).not.toHaveBeenCalled();
    expect(fills).toEqual(['#123456', '#123456', '#123456', '#123456']);
    expect(ctx.lineTo).toHaveBeenCalledTimes(4 * 7);
    handle.dispose();
    container.remove();
    vi.restoreAllMocks();
  });
});

/**
 * Um canvas falso que grava, a cada `fill()`, a cor e o raio da estrela (a 3ª chamada do contorno
 * é a ponta da direita, em `x + raio`).
 */
function recordStars() {
  const stars: { color: string; radius: number }[] = [];
  let points: [number, number][] = [];
  const ctx = {
    setTransform: vi.fn(),
    clearRect: vi.fn(),
    fillRect: vi.fn(),
    beginPath: () => {
      points = [];
    },
    moveTo: (x: number, y: number) => points.push([x, y]),
    lineTo: (x: number, y: number) => points.push([x, y]),
    closePath: vi.fn(),
    fill: () => {
      const [top, , right] = points;
      stars.push({ color: String(ctx.fillStyle), radius: (right?.[0] ?? 0) - (top?.[0] ?? 0) });
    },
    createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
    globalAlpha: 1,
    fillStyle: '' as unknown,
  };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    ctx as unknown as CanvasRenderingContext2D
  );
  let frame: FrameRequestCallback | undefined;
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
    frame = cb;
    return 1;
  });
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => undefined);
  return { stars, nextFrame: () => frame?.(16) };
}

describe('rosa misturado e configuração do site.json (#770)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('sem configuração: a 4ª e a 8ª estrelas saem 2,5× maiores (7,5 a 15 px), o resto de 3 a 6 px', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const { stars, nextFrame } = recordStars();
    const handle = createPixelTrail({ container });
    handle.emitFromElement(container, { count: 8 });
    nextFrame();

    // O laço desenha da última para a primeira: volta à ordem de nascimento.
    const radii = stars.map((star) => star.radius).reverse();
    expect(radii).toHaveLength(8);
    radii.forEach((radius, i) => {
      const big = (i + 1) % 4 === 0;
      expect(radius, `estrela ${i + 1}`).toBeGreaterThanOrEqual(big ? 7.5 : 3);
      expect(radius, `estrela ${i + 1}`).toBeLessThanOrEqual(big ? 15 : 6);
    });
    expect(new Set(stars.map((star) => star.color))).toEqual(new Set([PIXEL_TRAIL_FALLBACK_COLOR]));
    handle.dispose();
    container.remove();
  });

  it('o data-sparkles da camada troca a cor e o tamanho; inválido cai no padrão', () => {
    const container = document.createElement('div');
    container.dataset.sparkles = JSON.stringify({
      colors: ['#4A7FD0'],
      gradient: false,
      radius: 8,
      mix: false,
      mixEvery: 4,
      mixScale: 2.5,
    });
    document.body.appendChild(container);
    const { stars, nextFrame } = recordStars();
    const handle = createPixelTrail({ container });
    handle.emitFromElement(container, { count: 4 });
    nextFrame();
    expect(stars).toHaveLength(4);
    for (const star of stars) {
      expect(star.color).toBe('#4a7fd0');
      expect(star.radius).toBeGreaterThanOrEqual(8);
      expect(star.radius).toBeLessThanOrEqual(16);
    }
    handle.dispose();

    // Fora da regra (raio 50): o rosa misturado, sem lançar.
    container.dataset.sparkles = JSON.stringify({ radius: 50 });
    stars.length = 0;
    const fallback = createPixelTrail({ container });
    fallback.emitFromElement(container, { count: 4 });
    nextFrame();
    expect(stars.map((star) => star.color)).toEqual(Array(4).fill(PIXEL_TRAIL_FALLBACK_COLOR));
    expect(stars[0]?.radius).toBeGreaterThanOrEqual(7.5);
    fallback.dispose();
    container.remove();
  });
});

describe('createPixelTrail idle rAF', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('does not schedule rAF until particles spawn, and stops when empty', () => {
    const container = document.createElement('div');
    Object.defineProperty(container, 'getBoundingClientRect', {
      value: () => ({
        left: 0,
        top: 0,
        width: 200,
        height: 200,
        right: 200,
        bottom: 200,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }),
    });
    document.body.appendChild(container);

    const ctx = {
      setTransform: vi.fn(),
      clearRect: vi.fn(),
      fillRect: vi.fn(),
      globalAlpha: 1,
      fillStyle: '',
    };

    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      ctx as unknown as CanvasRenderingContext2D
    );

    const rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(1);
    const cancelSpy = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => undefined);

    const handle = createPixelTrail({ container, density: 2, minDistance: 0 });
    expect(rafSpy).not.toHaveBeenCalled();

    window.dispatchEvent(new PointerEvent('pointermove', { clientX: 40, clientY: 40 }));
    expect(rafSpy).toHaveBeenCalled();

    handle.dispose();
    expect(cancelSpy).toHaveBeenCalled();
    container.remove();
  });
});
