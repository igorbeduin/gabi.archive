import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const repoRoot = resolve(import.meta.dirname, '../..');
const tiltStyles = readFileSync(
  resolve(repoRoot, 'src/components/ui/TiltOnScroll/TiltOnScroll.styles.scss'),
  'utf8'
);
const collageStyles = readFileSync(
  resolve(repoRoot, 'src/components/ui/CollageEditable/CollageEditable.styles.scss'),
  'utf8'
);

describe('TiltOnScroll image sticker sizing CSS', () => {
  it('sizes direct img children to wrapper width with auto height', () => {
    expect(tiltStyles).toMatch(/display:\s*inline-block/);
    expect(tiltStyles).toMatch(/max-width:\s*100%/);
    expect(tiltStyles).toMatch(/> img\s*\{[\s\S]*width:\s*100%/);
    expect(tiltStyles).toMatch(/> img\s*\{[\s\S]*height:\s*auto/);
  });

  it('does not set inheritable line-height: 0 on the tilt root', () => {
    // Comments may mention the anti-pattern; assert no real declaration.
    expect(tiltStyles).not.toMatch(/^\s*line-height:\s*0\s*;/m);
  });

  it('keeps collage image tilts width-driven like direct sticker imgs', () => {
    expect(collageStyles).toMatch(/> \.tilt-on-scroll > img/);
    expect(collageStyles).toMatch(/> \.tilt-on-scroll:has\(> img\)/);
    expect(collageStyles).toMatch(
      /\.collage__g-img\.collage-editable\s*\{[\s\S]*?\.tilt-on-scroll\s*,?[\s\S]*?width:\s*100%/
    );
    expect(collageStyles).toMatch(
      /\.collage__g-img\.collage-editable\s*\{[\s\S]*?img,\s*\n\s*\.tilt-on-scroll\s*\{[\s\S]*?height:\s*auto/
    );
  });
});
