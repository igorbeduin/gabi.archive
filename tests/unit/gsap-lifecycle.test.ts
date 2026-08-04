import { beforeEach, describe, expect, it, vi } from 'vitest';
import { registerGsapLifecycle, runGsapCleanups } from '../../src/lib/gsap-lifecycle';

describe('GSAP Lifecycle Cleanup (ADR 001)', () => {
  beforeEach(() => {
    window.__gsapCleanups = [];
  });

  it('should execute all cleanup functions on astro:before-swap', () => {
    registerGsapLifecycle();

    const cleanup1 = vi.fn();
    const cleanup2 = vi.fn();
    window.__gsapCleanups.push(cleanup1, cleanup2);

    document.dispatchEvent(new Event('astro:before-swap'));

    expect(cleanup1).toHaveBeenCalledOnce();
    expect(cleanup2).toHaveBeenCalledOnce();
    expect(window.__gsapCleanups).toHaveLength(0);
  });

  it('should not throw if __gsapCleanups is empty', () => {
    expect(() => {
      runGsapCleanups();
      document.dispatchEvent(new Event('astro:before-swap'));
    }).not.toThrow();
  });

  it('should ensure __gsapCleanups exists after astro:page-load', () => {
    registerGsapLifecycle();
    // biome-ignore lint/suspicious/noExplicitAny: simulate cold navigation
    delete (window as any).__gsapCleanups;

    document.dispatchEvent(new Event('astro:page-load'));

    expect(Array.isArray(window.__gsapCleanups)).toBe(true);
  });
});
