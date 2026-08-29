/**
 * Wheel-only scroll direction observer.
 * Dispatches CustomEvents on an optional host element and/or invokes callbacks.
 */

export const SCROLL_OBSERVER_EVENTS = {
  scroll: 'scroll-observer:scroll',
  up: 'scroll-observer:up',
  down: 'scroll-observer:down',
  idle: 'scroll-observer:idle',
} as const;

export type ScrollObserverWheelDetail = {
  deltaY: number;
};

export type ScrollObserverCallbacks = {
  /** Any non-zero wheel delta (optional — not used by StarKeychain). */
  onScroll?: (detail: ScrollObserverWheelDetail) => void;
  onScrollUp?: (detail: ScrollObserverWheelDetail) => void;
  onScrollDown?: (detail: ScrollObserverWheelDetail) => void;
  /** Fired after `idleMs` with no further wheel events. */
  onIdle?: () => void;
};

export type BindScrollObserverOptions = ScrollObserverCallbacks & {
  idleMs?: number;
  target?: Window | HTMLElement;
  capture?: boolean;
  passive?: boolean;
};

const DEFAULT_IDLE_MS = 150;

function dispatchScrollEvent(
  el: HTMLElement | null,
  type: (typeof SCROLL_OBSERVER_EVENTS)[keyof typeof SCROLL_OBSERVER_EVENTS],
  detail?: ScrollObserverWheelDetail
) {
  if (!el) {
    return;
  }
  el.dispatchEvent(
    new CustomEvent(type, {
      bubbles: true,
      detail,
    })
  );
}

/**
 * Bind a wheel listener (window by default, capture + passive).
 * Returns a dispose function for View Transitions / teardown.
 */
export function bindScrollObserver(
  dispatchEl: HTMLElement | null,
  options: BindScrollObserverOptions = {}
): () => void {
  const {
    idleMs = DEFAULT_IDLE_MS,
    target = window,
    capture = true,
    passive = true,
    onScroll,
    onScrollUp,
    onScrollDown,
    onIdle,
  } = options;

  let idleTimer: ReturnType<typeof setTimeout> | undefined;

  const scheduleIdle = () => {
    if (idleTimer !== undefined) {
      clearTimeout(idleTimer);
    }
    idleTimer = setTimeout(() => {
      onIdle?.();
      dispatchScrollEvent(dispatchEl, SCROLL_OBSERVER_EVENTS.idle);
      idleTimer = undefined;
    }, idleMs);
  };

  const onWheel = (event: WheelEvent) => {
    const { deltaY } = event;
    if (deltaY === 0) {
      return;
    }

    const detail: ScrollObserverWheelDetail = { deltaY };

    onScroll?.(detail);
    dispatchScrollEvent(dispatchEl, SCROLL_OBSERVER_EVENTS.scroll, detail);

    if (deltaY < 0) {
      onScrollUp?.(detail);
      dispatchScrollEvent(dispatchEl, SCROLL_OBSERVER_EVENTS.up, detail);
    } else {
      onScrollDown?.(detail);
      dispatchScrollEvent(dispatchEl, SCROLL_OBSERVER_EVENTS.down, detail);
    }

    scheduleIdle();
  };

  target.addEventListener('wheel', onWheel as EventListener, { capture, passive });

  return () => {
    if (idleTimer !== undefined) {
      clearTimeout(idleTimer);
    }
    target.removeEventListener('wheel', onWheel as EventListener, { capture });
  };
}

const disposeByRoot = new WeakMap<HTMLElement, () => void>();

/**
 * Auto-bind every `[data-scroll-observer]` under `root` (Astro wrapper islands).
 */
export function initScrollObservers(root: ParentNode = document): void {
  const nodes = root.querySelectorAll<HTMLElement>(
    '[data-scroll-observer]:not([data-scroll-observer-bound])'
  );

  for (const el of nodes) {
    if (disposeByRoot.has(el)) {
      continue;
    }

    const idleMs = Number(el.dataset.idleMs) || DEFAULT_IDLE_MS;
    const dispose = bindScrollObserver(el, { idleMs });

    el.dataset.scrollObserverBound = 'true';
    disposeByRoot.set(el, dispose);

    const cleanup = () => {
      dispose();
      disposeByRoot.delete(el);
      el.removeAttribute('data-scroll-observer-bound');
      document.removeEventListener('astro:before-swap', cleanup);
    };

    document.addEventListener('astro:before-swap', cleanup);
  }
}
