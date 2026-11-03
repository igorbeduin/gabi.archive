/**
 * Coleta do RUM no navegador (#161, ADR 015). Roda uma vez por carga dura (o script do layout
 * não roda de novo nas navegações do `ClientRouter`).
 *
 * Só começa se o HTML trouxer `data-rum-sample` no `<html>` (o Worker só o põe com
 * `RUM_ENABLED=true`) e a visita cair na amostra. Fora da amostra, nada é observado e o
 * `web-vitals` nem é baixado. Dentro dela:
 *
 * - Web Vitals (`web-vitals`: LCP, INP, CLS, TTFB), da carga dura;
 * - mídias do R2 (Resource Timing), somadas por tipo de página e de mídia;
 * - long tasks, somadas por tipo de página;
 * - na home, uma janela parada (sem entrada do visitante): quadros longos, long tasks e animações;
 * - erros de JS não tratados, só a mensagem normalizada e o nome do arquivo.
 *
 * Tudo vai num beacon só quando a página fica oculta (`visibilitychange`/`pagehide`). Nada de
 * cookie, `localStorage`, identificador, `id`/`entries`/`navigationURL` do `web-vitals` ou URL.
 * Só observadores passivos: nenhum laço de `requestAnimationFrame` nem timer recorrente.
 */
import { getMediaBaseUrl } from '@gabi/catalog';
import { pageTypeOf } from './metrics';
import {
  type MediaKind,
  normalizeErrorFile,
  normalizeErrorMessage,
  RUM_MAX_EVENTS,
  RUM_PATH,
  RUM_VERSION,
  type RumEvent,
} from './rum';

/** Sem entrada do visitante por este tempo, a home conta como parada. */
export const IDLE_QUIET_MS = 2000;
/** Duração da janela parada medida na home. */
export const IDLE_WINDOW_MS = 5000;
/** Erros distintos guardados por visita. */
const MAX_ERRORS = 5;

/** Entrada do visitante (e a troca de aba) recomeça a espera da janela parada. */
const INPUT_EVENTS = [
  'pointerdown',
  'pointermove',
  'keydown',
  'wheel',
  'touchstart',
  'scroll',
  'visibilitychange',
];

type Vital = Extract<RumEvent, { t: 'vital' }>;
type Media = Extract<RumEvent, { t: 'media' }>;
type LongTask = Extract<RumEvent, { t: 'longtask' }>;
type JsError = Extract<RumEvent, { t: 'error' }>;

/** Long tasks contadas na janela parada (`count` só existe com a janela aberta). */
export interface IdleLongTasks {
  count: number | null;
  supported: boolean;
}

/** O que a visita juntou até o próximo envio. */
export interface RumQueue {
  vitals: Map<string, Vital>;
  media: Map<string, Media>;
  longtasks: Map<string, LongTask>;
  errors: Map<string, JsError>;
  idle: RumEvent[];
}

export const emptyQueue = (): RumQueue => ({
  vitals: new Map(),
  media: new Map(),
  longtasks: new Map(),
  errors: new Map(),
  idle: [],
});

const currentPage = () => pageTypeOf(location.pathname);

/** Tipo de mídia pela extensão; `null` para o que não é mídia (JSON, fontes…). */
export function mediaKindOf(url: string): MediaKind | null {
  const ext = new URL(url).pathname.split('.').pop()?.toLowerCase() ?? '';
  if (ext === 'gif') {
    return 'gif';
  }
  if (['jpg', 'jpeg', 'png', 'webp', 'avif'].includes(ext)) {
    return 'image';
  }
  return ['mp4', 'webm', 'mov'].includes(ext) ? 'video' : null;
}

const round = (ms: number) => Math.round(ms);

/** Soma uma mídia do R2 no agregado da página. */
export function addMedia(
  queue: RumQueue,
  page: string,
  kind: MediaKind,
  ms: number,
  bytes: number
) {
  const key = `${page}:${kind}`;
  const item = queue.media.get(key) ?? {
    t: 'media',
    page,
    kind,
    count: 0,
    maxMs: 0,
    totalMs: 0,
    bytes: 0,
  };
  item.count += 1;
  item.maxMs = Math.max(item.maxMs, round(ms));
  item.totalMs += round(ms);
  item.bytes += Math.max(0, Math.round(bytes));
  queue.media.set(key, item);
}

/** Soma uma long task no agregado da página. */
export function addLongTask(queue: RumQueue, page: string, ms: number) {
  const item = queue.longtasks.get(page) ?? { t: 'longtask', page, count: 0, totalMs: 0, maxMs: 0 };
  item.count += 1;
  item.totalMs += round(ms);
  item.maxMs = Math.max(item.maxMs, round(ms));
  queue.longtasks.set(page, item);
}

/** Guarda um erro (mensagem normalizada + arquivo), contando as repetições; no máximo 5 distintos. */
export function addError(queue: RumQueue, page: string, message: string, file: string) {
  const normalized = normalizeErrorMessage(message) || 'sem mensagem';
  const key = `${page}:${normalized}:${file}`;
  const item = queue.errors.get(key);
  if (item) {
    item.count += 1;
    return;
  }
  if (queue.errors.size < MAX_ERRORS) {
    queue.errors.set(key, { t: 'error', page, message: normalized, file, count: 1 });
  }
}

/** O beacon do que está na fila (e esvazia a fila), ou `null` se não há nada. */
export function drainQueue(queue: RumQueue): string | null {
  const events: RumEvent[] = [
    ...queue.vitals.values(),
    ...queue.idle,
    // Erros antes dos agregados: no corte de 24 eventos, eles não se perdem.
    ...queue.errors.values(),
    ...queue.longtasks.values(),
    ...queue.media.values(),
  ].slice(0, RUM_MAX_EVENTS);
  queue.vitals.clear();
  queue.media.clear();
  queue.longtasks.clear();
  queue.errors.clear();
  queue.idle = [];
  return events.length > 0 ? JSON.stringify({ v: RUM_VERSION, events }) : null;
}

function send(body: string) {
  const blob = new Blob([body], { type: 'application/json' });
  if (navigator.sendBeacon?.(RUM_PATH, blob)) {
    return;
  }
  fetch(RUM_PATH, {
    method: 'POST',
    body: blob,
    keepalive: true,
    credentials: 'same-origin',
  }).catch(() => {
    // Métrica perdida não é erro do visitante.
  });
}

/** Se o navegador tem o tipo de entrada de performance. */
const supports = (type: string) =>
  typeof PerformanceObserver !== 'undefined' &&
  (PerformanceObserver.supportedEntryTypes ?? []).includes(type);

function observe(
  type: string,
  onEntry: (entry: PerformanceEntry) => void
): PerformanceObserver | null {
  if (!supports(type)) {
    return null;
  }
  const observer = new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      onEntry(entry);
    }
  });
  observer.observe({ type, buffered: true });
  return observer;
}

function watchMedia(queue: RumQueue) {
  const base = `${getMediaBaseUrl()}/`;
  observe('resource', (entry) => {
    if (!entry.name.startsWith(base)) {
      return;
    }
    const kind = mediaKindOf(entry.name);
    if (kind) {
      // Sem `Timing-Allow-Origin` no R2, o navegador dá 0 em `transferSize`.
      addMedia(
        queue,
        currentPage(),
        kind,
        entry.duration,
        (entry as PerformanceResourceTiming).transferSize
      );
    }
  });
}

function watchErrors(queue: RumQueue) {
  addEventListener('error', (event) => {
    addError(
      queue,
      currentPage(),
      event.message ?? '',
      normalizeErrorFile(event.filename ?? '', location.origin)
    );
  });
  addEventListener('unhandledrejection', (event) => {
    const reason = event.reason as { message?: unknown } | undefined;
    const message = typeof reason?.message === 'string' ? reason.message : String(event.reason);
    addError(queue, currentPage(), message, 'promise');
  });
}

/**
 * Na home, uma janela de `IDLE_WINDOW_MS` depois de `IDLE_QUIET_MS` sem entrada: quantos quadros
 * longos (Long Animation Frames, só no Chromium; `-1` sem suporte) e long tasks a página gasta
 * parada, e quantas animações CSS/WAAPI estão rodando. Uma vez por visita; entrada no meio da
 * janela recomeça a espera. Navegar para fora da home cancela.
 */
export function watchIdleHome(queue: RumQueue, longtasksInWindow: IdleLongTasks): void {
  if (currentPage() !== 'home') {
    return;
  }
  let timer = 0;
  let frames = 0;
  let framesMs = 0;
  let frameObserver: PerformanceObserver | null = null;
  let animations = 0;
  const stopWindow = () => {
    // Os quadros que chegaram e ainda não foram entregues ao callback entram na conta.
    for (const entry of frameObserver?.takeRecords() ?? []) {
      frames += 1;
      framesMs += entry.duration;
    }
    frameObserver?.disconnect();
    frameObserver = null;
    longtasksInWindow.count = null;
  };
  const finish = () => {
    for (const type of INPUT_EVENTS) {
      removeEventListener(type, restart, true);
    }
    clearTimeout(timer);
    stopWindow();
  };
  const close = () => {
    // Aba oculta no meio da janela: nada foi pintado, a janela não vale; recomeça ao voltar.
    if (document.visibilityState === 'hidden') {
      restart();
      return;
    }
    const supported = frameObserver !== null;
    const longtasks = longtasksInWindow.supported ? (longtasksInWindow.count ?? 0) : -1;
    stopWindow();
    finish();
    if (currentPage() === 'home') {
      queue.idle.push({
        t: 'idle',
        page: 'home',
        windowMs: IDLE_WINDOW_MS,
        frames: supported ? frames : -1,
        framesMs: round(framesMs),
        longtasks,
        animations,
      });
    }
  };
  const open = () => {
    if (currentPage() !== 'home') {
      finish();
      return;
    }
    // Com a aba oculta, espera ela voltar (o `visibilitychange` chama `restart`).
    if (document.visibilityState === 'hidden') {
      return;
    }
    frames = 0;
    framesMs = 0;
    longtasksInWindow.count = 0;
    animations = (document.getAnimations?.() ?? []).filter((a) => a.playState === 'running').length;
    if (supports('long-animation-frame')) {
      frameObserver = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          frames += 1;
          framesMs += entry.duration;
        }
      });
      frameObserver.observe({ type: 'long-animation-frame' });
    }
    timer = window.setTimeout(close, IDLE_WINDOW_MS);
  };
  function restart() {
    clearTimeout(timer);
    stopWindow();
    if (currentPage() !== 'home') {
      finish();
      return;
    }
    timer = window.setTimeout(open, IDLE_QUIET_MS);
  }
  for (const type of INPUT_EVENTS) {
    addEventListener(type, restart, { capture: true, passive: true });
  }
  restart();
}

async function watchVitals(queue: RumQueue, page: string) {
  const { onCLS, onINP, onLCP, onTTFB } = await import('web-vitals');
  // Só nome, valor, nota e tipo de navegação: nunca `id`, `entries` nem `navigationURL`.
  const report = (metric: {
    name: string;
    value: number;
    rating: Vital['rating'];
    navigationType: string;
  }) => {
    queue.vitals.set(metric.name, {
      t: 'vital',
      page,
      name: metric.name as Vital['name'],
      value: metric.name === 'CLS' ? Math.round(metric.value * 1000) / 1000 : round(metric.value),
      rating: metric.rating,
      nav: metric.navigationType,
    });
  };
  onLCP(report);
  onINP(report);
  onCLS(report);
  onTTFB(report);
}

/** Lê a amostragem do `<html>` e sorteia a visita. */
export function rumSampleOf(root: HTMLElement): number | null {
  const raw = root.dataset.rumSample;
  if (raw === undefined) {
    return null;
  }
  const sample = Number(raw);
  return Number.isFinite(sample) ? Math.min(Math.max(sample, 0), 1) : null;
}

let installed = false;

/** Liga o RUM nesta carga, se o HTML pedir e a visita cair na amostra. */
export function installRum(random: () => number = Math.random): void {
  const sample = rumSampleOf(document.documentElement);
  if (installed || sample === null || !(random() < sample)) {
    return;
  }
  installed = true;
  const queue = emptyQueue();
  const loadPage = currentPage();
  const longtasksInWindow: IdleLongTasks = { count: null, supported: supports('longtask') };
  watchMedia(queue);
  observe('longtask', (entry) => {
    addLongTask(queue, currentPage(), entry.duration);
    if (longtasksInWindow.count !== null) {
      longtasksInWindow.count += 1;
    }
  });
  watchErrors(queue);
  watchIdleHome(queue, longtasksInWindow);
  const flush = () => {
    const body = drainQueue(queue);
    if (body) {
      send(body);
    }
  };
  // Na fase de bolha da `window`: roda depois dos ouvintes do `web-vitals`, que usam a captura,
  // e o CLS e o INP finais entram neste envio. Registrado já, para uma visita que sai antes de o
  // `web-vitals` carregar ainda mandar o resto.
  addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      flush();
    }
  });
  addEventListener('pagehide', flush);
  watchVitals(queue, loadPage).catch(() => {
    // Sem o pacote (rede), segue sem os Web Vitals.
  });
}
