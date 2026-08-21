import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const repoRoot = resolve(import.meta.dirname, '../..');
const styles = readFileSync(
  resolve(repoRoot, 'src/components/ui/RotateOnScroll/RotateOnScroll.styles.scss'),
  'utf8'
);
const collageStyles = readFileSync(
  resolve(repoRoot, 'src/components/ui/CollageEditable/CollageEditable.styles.scss'),
  'utf8'
);

describe('RotateOnScroll image sticker sizing CSS', () => {
  it('uses inline-block wrapper and sizes direct img children like TiltOnScroll', () => {
    expect(styles).toMatch(/\.rotate-on-scroll\s*\{/);
    expect(styles).toMatch(/display:\s*inline-block/);
    expect(styles).toMatch(/> img\s*\{[\s\S]*width:\s*100%/);
    expect(styles).toMatch(/> img\s*\{[\s\S]*height:\s*auto/);
  });

  it('keeps collage rotate stickers width-driven and fills RightGifStar crop box', () => {
    expect(collageStyles).toMatch(/\.rotate-on-scroll > img/);
    expect(collageStyles).toMatch(/\.rotate-on-scroll:has\(> img\)/);
    expect(collageStyles).toMatch(
      /\.collage__star--right-gif\.collage-editable\s*\{[\s\S]*?\.rotate-on-scroll\s*\{[\s\S]*?aspect-ratio:\s*117\s*\/\s*113/
    );
  });
});
