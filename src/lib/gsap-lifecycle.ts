/**
 * GSAP cleanup registry for Astro View Transitions (ADR 001 / ADR 002).
 * Components push teardown callbacks onto `window.__gsapCleanups`; this module
 * runs them on `astro:before-swap` so tweens/Observers do not leak across routes.
 */

export function runGsapCleanups(): void {
  if (!window.__gsapCleanups) {
    return;
  }
  for (const cleanup of window.__gsapCleanups) {
    cleanup();
  }
  window.__gsapCleanups = [];
}

let registered = false;

/** Register transition hooks once (call from Layout.astro client script). */
export function registerGsapLifecycle(): void {
  if (registered) {
    return;
  }
  registered = true;
  document.addEventListener('astro:before-swap', runGsapCleanups);
  document.addEventListener('astro:page-load', () => {
    window.__gsapCleanups = window.__gsapCleanups || [];
  });
}
