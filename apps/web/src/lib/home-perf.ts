/**
 * Home-page performance instrumentation.
 *
 * Enable (any of):
 * - URL: `?perf=1` (or `?perf=true`)
 * - localStorage: `gabi-perf` = `1`
 * - build env: `PUBLIC_PERF=true`
 *
 * Disable: `?perf=0` or localStorage `gabi-perf=0`.
 *
 * When on, records Performance marks/measures under the `gabi:` prefix and
 * prints a ranked console summary after load. Also exposes:
 *   window.__gabiHomePerf.report()
 *   window.__gabiHomePerf.dump()
 */

export const HOME_PERF_STORAGE_KEY = 'gabi-perf';
export const HOME_PERF_MARK_PREFIX = 'gabi:';

type Sample = {
  name: string;
  durationMs: number;
  detail?: Record<string, unknown>;
};

type HomePerfApi = {
  enabled: boolean;
  mark: (name: string, detail?: Record<string, unknown>) => void;
  measure: (name: string, startMark: string, endMark?: string) => number | undefined;
  timeSync: <T>(name: string, fn: () => T, detail?: Record<string, unknown>) => T;
  timeAsync: <T>(
    name: string,
    fn: () => Promise<T>,
    detail?: Record<string, unknown>
  ) => Promise<T>;
  record: (name: string, durationMs: number, detail?: Record<string, unknown>) => void;
  report: () => Sample[];
  dump: () => void;
  samples: () => readonly Sample[];
};

declare global {
  interface Window {
    __gabiHomePerf?: HomePerfApi;
  }
}

const samples: Sample[] = [];
let enabledCache: boolean | null = null;
let observersStarted = false;
let reportScheduled = false;

function readQueryFlag(): boolean | null {
  try {
    const raw = new URLSearchParams(window.location.search).get('perf');
    if (raw == null) {
      return null;
    }
    if (raw === '0' || raw === 'false' || raw === 'off') {
      return false;
    }
    return true;
  } catch {
    return null;
  }
}

function readStorageFlag(): boolean | null {
  try {
    const stored = localStorage.getItem(HOME_PERF_STORAGE_KEY);
    if (stored === '1') {
      return true;
    }
    if (stored === '0') {
      return false;
    }
  } catch {
    // private mode
  }
  return null;
}

function persistFromQuery(): void {
  const q = readQueryFlag();
  if (q == null) {
    return;
  }
  try {
    localStorage.setItem(HOME_PERF_STORAGE_KEY, q ? '1' : '0');
  } catch {
    // ignore
  }
}

/** Whether Home perf instrumentation is active (safe to call on server — false). */
export function isHomePerfEnabled(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  if (enabledCache != null) {
    return enabledCache;
  }

  persistFromQuery();

  const query = readQueryFlag();
  if (query != null) {
    enabledCache = query;
    return enabledCache;
  }

  const stored = readStorageFlag();
  if (stored != null) {
    enabledCache = stored;
    return enabledCache;
  }

  enabledCache = import.meta.env.PUBLIC_PERF === 'true';
  return enabledCache;
}

function markName(name: string): string {
  return `${HOME_PERF_MARK_PREFIX}${name}`;
}

function pushSample(name: string, durationMs: number, detail?: Record<string, unknown>) {
  samples.push({ name, durationMs, detail });
}

export function homePerfMark(name: string, detail?: Record<string, unknown>): void {
  if (!isHomePerfEnabled()) {
    return;
  }
  try {
    performance.mark(markName(name), detail ? { detail } : undefined);
  } catch {
    performance.mark(markName(name));
  }
}

export function homePerfMeasure(
  name: string,
  startMark: string,
  endMark?: string
): number | undefined {
  if (!isHomePerfEnabled()) {
    return undefined;
  }
  try {
    const measureName = markName(name);
    const start = markName(startMark);
    const end = endMark ? markName(endMark) : undefined;
    const entry = end
      ? performance.measure(measureName, start, end)
      : performance.measure(measureName, start);
    const duration = entry?.duration ?? 0;
    pushSample(name, duration);
    return duration;
  } catch {
    return undefined;
  }
}

export function homePerfRecord(
  name: string,
  durationMs: number,
  detail?: Record<string, unknown>
): void {
  if (!isHomePerfEnabled()) {
    return;
  }
  pushSample(name, durationMs, detail);
  homePerfMark(`${name}:done`, { ...(detail ?? {}), durationMs });
}

let markSeq = 0;

export function homePerfTimeSync<T>(
  name: string,
  fn: () => T,
  detail?: Record<string, unknown>
): T {
  if (!isHomePerfEnabled()) {
    return fn();
  }
  const id = ++markSeq;
  const t0 = performance.now();
  homePerfMark(`${name}:start#${id}`, detail);
  try {
    return fn();
  } finally {
    const durationMs = performance.now() - t0;
    homePerfMark(`${name}:end#${id}`);
    try {
      performance.measure(
        markName(name),
        markName(`${name}:start#${id}`),
        markName(`${name}:end#${id}`)
      );
    } catch {
      // ignore missing marks
    }
    pushSample(name, durationMs, detail);
  }
}

export async function homePerfTimeAsync<T>(
  name: string,
  fn: () => Promise<T>,
  detail?: Record<string, unknown>
): Promise<T> {
  if (!isHomePerfEnabled()) {
    return fn();
  }
  const id = ++markSeq;
  const t0 = performance.now();
  homePerfMark(`${name}:start#${id}`, detail);
  try {
    return await fn();
  } finally {
    const durationMs = performance.now() - t0;
    homePerfMark(`${name}:end#${id}`);
    try {
      performance.measure(
        markName(name),
        markName(`${name}:start#${id}`),
        markName(`${name}:end#${id}`)
      );
    } catch {
      // ignore
    }
    pushSample(name, durationMs, detail);
  }
}

function collectNavigationHints(): Record<string, number | string | undefined> {
  const nav = performance.getEntriesByType('navigation')[0] as
    | PerformanceNavigationTiming
    | undefined;
  const paint = performance.getEntriesByType('paint');
  const fcp = paint.find((p) => p.name === 'first-contentful-paint')?.startTime;
  const lcpEntries = performance.getEntriesByType('largest-contentful-paint') as
    | PerformanceEntry[]
    | undefined;
  const lcp = lcpEntries?.length
    ? (lcpEntries[lcpEntries.length - 1] as PerformanceEntry & { startTime: number }).startTime
    : undefined;

  return {
    ttfbMs: nav ? nav.responseStart : undefined,
    domContentLoadedMs: nav ? nav.domContentLoadedEventEnd : undefined,
    loadEventMs: nav ? nav.loadEventEnd : undefined,
    transferSize: nav?.transferSize,
    fcpMs: fcp,
    lcpMs: lcp,
  };
}

function resourceRowsForHome(): Array<Record<string, string | number>> {
  const interesting =
    /\/(images\/(gabi|flores|chaveiro|gabi-perolas|estrelinha)|fonts\/|ClientRouter|_astro)/i;
  return performance
    .getEntriesByType('resource')
    .filter((e) => interesting.test(e.name))
    .map((e) => {
      const r = e as PerformanceResourceTiming;
      return {
        name: r.name.replace(/^https?:\/\/[^/]+/, '').slice(0, 80),
        durationMs: +r.duration.toFixed(1),
        transferKb: +((r.transferSize || 0) / 1024).toFixed(1),
        decodedKb: +((r.decodedBodySize || 0) / 1024).toFixed(1),
      };
    })
    .sort((a, b) => Number(b.durationMs) - Number(a.durationMs))
    .slice(0, 20);
}

export function homePerfReport(): Sample[] {
  if (!isHomePerfEnabled()) {
    return [];
  }

  const ranked = [...samples].sort((a, b) => b.durationMs - a.durationMs);
  const nav = collectNavigationHints();

  console.groupCollapsed(
    `%c[gabi-home-perf] report (${ranked.length} samples)`,
    'color:#3795f0;font-weight:bold'
  );
  console.table(
    ranked.map((s) => ({
      name: s.name,
      ms: +s.durationMs.toFixed(1),
      detail: s.detail ? JSON.stringify(s.detail).slice(0, 120) : '',
    }))
  );
  console.log('navigation / paint', nav);
  console.table(resourceRowsForHome());
  console.log(
    'Tip: window.__gabiHomePerf.report() · disable with ?perf=0 or localStorage gabi-perf=0'
  );
  console.groupEnd();

  return ranked;
}

function scheduleReport(): void {
  if (!isHomePerfEnabled() || reportScheduled) {
    return;
  }
  reportScheduled = true;

  const run = () => homePerfReport();
  window.addEventListener('load', () => {
    // Wait for late GIF decode + halo retries (100/400ms).
    window.setTimeout(run, 2500);
  });
  // Fallback if `load` already fired.
  if (document.readyState === 'complete') {
    window.setTimeout(run, 2500);
  }
}

function startWebVitalsObservers(): void {
  if (!isHomePerfEnabled() || observersStarted) {
    return;
  }
  observersStarted = true;

  try {
    const po = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (entry.entryType === 'largest-contentful-paint') {
          homePerfRecord('web-vital:lcp', entry.startTime, {
            size: (entry as PerformanceEntry & { size?: number }).size,
            url: (entry as PerformanceEntry & { url?: string }).url,
          });
        }
        if (
          entry.entryType === 'layout-shift' &&
          !(entry as unknown as { hadRecentInput?: boolean }).hadRecentInput
        ) {
          const shiftValue = (entry as unknown as { value: number }).value;
          homePerfRecord('web-vital:cls-shift', shiftValue * 1000, {
            value: shiftValue,
          });
        }
      }
    });
    po.observe({ type: 'largest-contentful-paint', buffered: true } as PerformanceObserverInit);
    po.observe({ type: 'layout-shift', buffered: true } as PerformanceObserverInit);
  } catch {
    // older browsers
  }
}

/** Install window API + observers once (idempotent). */
export function installHomePerf(): HomePerfApi | null {
  if (typeof window === 'undefined') {
    return null;
  }
  if (!isHomePerfEnabled()) {
    return null;
  }

  if (window.__gabiHomePerf) {
    return window.__gabiHomePerf;
  }

  const api: HomePerfApi = {
    enabled: true,
    mark: homePerfMark,
    measure: homePerfMeasure,
    timeSync: homePerfTimeSync,
    timeAsync: homePerfTimeAsync,
    record: homePerfRecord,
    report: homePerfReport,
    dump: () => {
      homePerfReport();
    },
    samples: () => samples,
  };

  window.__gabiHomePerf = api;
  homePerfMark('boot');
  startWebVitalsObservers();
  scheduleReport();
  console.info(
    '%c[gabi-home-perf] ON — marks use prefix "gabi:". Summary in ~2.5s after load.',
    'color:#3795f0;font-weight:bold'
  );
  return api;
}
