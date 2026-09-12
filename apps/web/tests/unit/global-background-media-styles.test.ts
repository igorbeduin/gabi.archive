import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const repoRoot = resolve(import.meta.dirname, '../..');
const variables = readFileSync(resolve(repoRoot, '../../packages/styles/_variables.scss'), 'utf8');

describe('GlobalBackgroundMedia stacking CSS', () => {
  it('does not place the hover background behind the body with a negative z-index', () => {
    const match = variables.match(/\$video-z-index:\s*(-?\d+)/);
    expect(match).not.toBeNull();
    expect(Number(match?.[1])).toBeGreaterThanOrEqual(0);
  });
});
