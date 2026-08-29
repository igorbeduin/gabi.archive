/** No-op stand-in so HaloTitle can compile without the Home perf HUD. */

export function isHomePerfEnabled(): boolean {
  return false;
}

export function homePerfTimeSync<T>(
  _name: string,
  fn: () => T,
  _detail?: Record<string, unknown>
): T {
  return fn();
}

export function homePerfRecord(
  _name: string,
  _durationMs: number,
  _detail?: Record<string, unknown>
): void {}
