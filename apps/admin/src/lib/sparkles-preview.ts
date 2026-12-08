import {
  paintSparkle,
  type Sparkles,
  sparkleColor,
  sparkleFill,
  sparkleRadius,
  spawnTrailParticle,
  stepTrailParticle,
  type TrailEmitMode,
  type TrailParticle,
  trailParticleAlpha,
} from '@gabi/catalog';

/**
 * Prévia ao vivo dos brilhinhos (#770) na seção "Brilhinhos" do `/admin/site`, ao lado dos
 * controles, como a do seletor de cor da #764. Duas camadas no mesmo quadro:
 *
 * 1. **Amostra** (`[data-sparkles-sample]`): uma fileira parada de `PREVIEW_SAMPLE_COUNT` estrelas
 *    na ordem em que nascem (a 4ª, a 8ª… grandes com a mistura), no tamanho do meio da faixa e com as
 *    cores da lista em sequência. Redesenhada a cada mudança; aparece também com movimento reduzido.
 * 2. **Rastro** (`[data-sparkles-trail]`): o rastro do site com a mesma estrela e a mesma física
 *    (`@gabi/catalog`, `sparkle-motion.ts`) quando o ponteiro passa pelo quadro, e uma explosão a cada
 *    mudança. Com `prefers-reduced-motion`, não anima.
 */

/** Estrelas da amostra parada: duas voltas da mistura padrão (a 4ª e a 8ª grandes). */
export const PREVIEW_SAMPLE_COUNT = 8;

/** Altura da fileira da amostra, em fração da altura do quadro. */
export const PREVIEW_SAMPLE_ROW = 0.72;

/** Rastro: os mesmos limites de distância e de tempo do site (`PIXEL_TRAIL_DEFAULTS`). */
const TRAIL_MIN_DISTANCE = 12;
const TRAIL_THROTTLE_MS = 32;
const BURST_COUNT = 6;
/** Intervalo mínimo entre explosões da mudança: arrastar o seletor de cor não enche o quadro. */
const BURST_THROTTLE_MS = 250;

/** O que a prévia desenha: a configuração válida (ou `null`, que mantém a anterior) e a cor do About. */
export type SparklesPreviewSource = () => { sparkles: Sparkles | null; fallback: string };

export type SparklesPreview = {
  /** A configuração mudou: redesenha a amostra e solta uma explosão. */
  refresh: () => void;
  dispose: () => void;
};

/** Centro da estrela `index` (de 1) da amostra, em px CSS do quadro. */
export function sampleStarCenter(index: number, width: number, height: number) {
  // Em px inteiros: a estrela fica no mesmo lugar em toda tela (e o E2E lê o pixel do centro).
  return {
    x: Math.round((width * (index - 0.5)) / PREVIEW_SAMPLE_COUNT),
    y: Math.round(height * PREVIEW_SAMPLE_ROW),
  };
}

/**
 * Cor da estrela `index` (de 1) da amostra: as cores da lista em sequência, para todas aparecerem,
 * ou a cor do About sem a lista.
 */
export function sampleStarColor(sparkles: Sparkles, fallback: string, index: number): string {
  const colors = sparkles.colors;
  return colors?.[(index - 1) % colors.length] ?? fallback;
}

/** Ajusta o canvas ao quadro (px do aparelho, até 2×) e devolve o contexto e o tamanho em px CSS. */
function fitCanvas(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d');
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const width = Math.max(1, Math.floor(rect.width * dpr));
  const height = Math.max(1, Math.floor(rect.height * dpr));
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, width: rect.width, height: rect.height };
}

/** Quadros de 60 Hz desde o anterior (até 3); o primeiro conta 1. */
const framesSince = (prevTs: number, ts: number) =>
  prevTs > 0 ? Math.min(3, Math.max(0, (ts - prevTs) / (1000 / 60))) : 1;

export function mountSparklesPreview(
  box: HTMLElement,
  source: SparklesPreviewSource
): SparklesPreview {
  const sample = box.querySelector<HTMLCanvasElement>('[data-sparkles-sample]');
  const trail = box.querySelector<HTMLCanvasElement>('[data-sparkles-trail]');
  const animate = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let current: Sparkles | null = null;
  let fallback = '';
  const particles: (TrailParticle & { color: string })[] = [];
  let spawned = 0;
  let rafId = 0;
  let prevTs = 0;
  let lastX = Number.NEGATIVE_INFINITY;
  let lastY = 0;
  let lastSpawn = 0;
  let lastBurst = Number.NEGATIVE_INFINITY;

  const read = () => {
    const next = source();
    current = next.sparkles ?? current;
    fallback = next.fallback;
    return current;
  };

  const drawSample = () => {
    const sparkles = read();
    if (!sample || !sparkles) {
      return;
    }
    const { ctx, width, height } = fitCanvas(sample);
    if (!ctx) {
      return;
    }
    ctx.clearRect(0, 0, width, height);
    for (let i = 1; i <= PREVIEW_SAMPLE_COUNT; i++) {
      const { x, y } = sampleStarCenter(i, width, height);
      const radius = sparkleRadius(sparkles, i, () => 0.5);
      paintSparkle(
        ctx,
        { x, y, radius },
        sparkleFill(sparkles, fallback, sampleStarColor(sparkles, fallback, i))
      );
    }
  };

  const tick = (ts: number) => {
    rafId = 0;
    const sparkles = current;
    const fitted = trail ? fitCanvas(trail) : null;
    if (!fitted?.ctx || !sparkles) {
      particles.length = 0;
      return;
    }
    const { ctx, width, height } = fitted;
    const frames = framesSince(prevTs, ts);
    prevTs = ts;
    ctx.clearRect(0, 0, width, height);
    // Da última para a primeira (como o site), tirando as que morreram.
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i] as TrailParticle & { color: string };
      if (!stepTrailParticle(p, frames)) {
        particles.splice(i, 1);
        continue;
      }
      ctx.globalAlpha = trailParticleAlpha(p);
      paintSparkle(ctx, p, sparkleFill(sparkles, fallback, p.color));
    }
    ctx.globalAlpha = 1;
    if (particles.length > 0) {
      rafId = requestAnimationFrame(tick);
    } else {
      prevTs = 0;
    }
  };

  const spawn = (x: number, y: number, count: number, mode: TrailEmitMode) => {
    const sparkles = current;
    if (!animate || !sparkles) {
      return;
    }
    for (let i = 0; i < count; i++) {
      spawned += 1;
      particles.push({
        ...spawnTrailParticle(x, y, sparkleRadius(sparkles, spawned), mode, 0),
        color: sparkleColor(sparkles, fallback),
      });
    }
    if (!rafId) {
      rafId = requestAnimationFrame(tick);
    }
  };

  const onPointerMove = (event: PointerEvent) => {
    const now = performance.now();
    if (now - lastSpawn < TRAIL_THROTTLE_MS) {
      return;
    }
    const dx = event.clientX - lastX;
    const dy = event.clientY - lastY;
    // A primeira passagem (`lastX` infinito) sempre solta uma estrela.
    if (dx * dx + dy * dy < TRAIL_MIN_DISTANCE * TRAIL_MIN_DISTANCE) {
      return;
    }
    lastX = event.clientX;
    lastY = event.clientY;
    lastSpawn = now;
    const rect = box.getBoundingClientRect();
    spawn(event.clientX - rect.left, event.clientY - rect.top, 1, 'fall');
  };

  const refresh = () => {
    drawSample();
    const now = performance.now();
    if (now - lastBurst < BURST_THROTTLE_MS) {
      return;
    }
    lastBurst = now;
    const rect = box.getBoundingClientRect();
    spawn(rect.width / 2, rect.height * 0.3, BURST_COUNT, 'pop');
  };

  box.addEventListener('pointermove', onPointerMove);
  window.addEventListener('resize', drawSample);
  drawSample();

  return {
    refresh,
    dispose: () => {
      box.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('resize', drawSample);
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      particles.length = 0;
    },
  };
}
