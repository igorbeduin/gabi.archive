import { describe, expect, it } from 'vitest';
import { isSafeR2ObjectKey } from '../src/safe-r2-key';

describe('isSafeR2ObjectKey', () => {
  it('accepts catalog prefixes', () => {
    expect(isSafeR2ObjectKey('archive/ph-01.jpg')).toBe(true);
    expect(isSafeR2ObjectKey('colagens/flor.jpg')).toBe(true);
    expect(isSafeR2ObjectKey('catalogs/archive.manifest.json')).toBe(true);
  });

  it('rejects traversal and absolute paths', () => {
    expect(isSafeR2ObjectKey('../etc/passwd')).toBe(false);
    expect(isSafeR2ObjectKey('/archive/a.jpg')).toBe(false);
    expect(isSafeR2ObjectKey('archive/../../x')).toBe(false);
    expect(isSafeR2ObjectKey('not-a-prefix/x.jpg')).toBe(false);
  });
});
