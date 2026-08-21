import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const repoRoot = resolve(import.meta.dirname, '../..');
const styles = readFileSync(
  resolve(repoRoot, 'src/components/ui/RotateOnScroll/RotateOnScroll.styles.scss'),
  'utf8'
);

describe('RotateOnScroll image sticker sizing CSS', () => {
  it('uses inline-block wrapper and sizes direct img children like TiltOnScroll', () => {
    expect(styles).toMatch(/\.rotate-on-scroll\s*\{/);
    expect(styles).toMatch(/display:\s*inline-block/);
    expect(styles).toMatch(/> img\s*\{[\s\S]*width:\s*100%/);
    expect(styles).toMatch(/> img\s*\{[\s\S]*height:\s*auto/);
  });
});
