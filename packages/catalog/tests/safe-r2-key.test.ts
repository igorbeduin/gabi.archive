import { describe, expect, it } from 'vitest';
import { isSafeMediaKey, isSafeR2ObjectKey } from '../src/safe-r2-key';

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

describe('isSafeMediaKey', () => {
  it('accepts media prefixes only', () => {
    expect(isSafeMediaKey('archive/ph-01.jpg')).toBe(true);
    expect(isSafeMediaKey('music/lullaby-abc.mp3')).toBe(true);
    expect(isSafeMediaKey('hover/langart.jpg')).toBe(true);
  });

  it('rejects database documents, traversal and unknown prefixes', () => {
    expect(isSafeMediaKey('catalogs/db.json')).toBe(false);
    expect(isSafeMediaKey('catalogs/archive.manifest.json')).toBe(false);
    expect(isSafeMediaKey('archive/../catalogs/db.json')).toBe(false);
    expect(isSafeMediaKey('/archive/a.jpg')).toBe(false);
    expect(isSafeMediaKey('not-a-prefix/x.jpg')).toBe(false);
  });
});
