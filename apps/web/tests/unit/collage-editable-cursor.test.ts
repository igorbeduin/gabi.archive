import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const repoRoot = resolve(import.meta.dirname, '../..');
const globalScss = readFileSync(resolve(repoRoot, 'src/styles/global.scss'), 'utf8');
const collageStyles = readFileSync(
  resolve(repoRoot, 'src/components/ui/CollageEditable/CollageEditable.styles.scss'),
  'utf8'
);

describe('CollageEditable cursor CSS', () => {
  it('does not apply grab to all interactive pieces in global.scss', () => {
    expect(globalScss).not.toMatch(
      /html\s+\.collage-editable--interactive\s+\.collage-editable__drag-handle[\s\S]*?cursor:[^;]*grab/
    );
    expect(globalScss).not.toMatch(
      /html\s+\.collage-editable--interactive\s+\.collage-editable__rotate[\s\S]*?cursor:[^;]*grab/
    );
  });

  it('gates play-mode grab/grabbing on data-collage-editing in global.scss', () => {
    expect(globalScss).toMatch(
      /\[data-collage-hud='on'\][\s\S]*data-collage-editing='true'[\s\S]*cursor:\s*var\(--cursor-gabi-grab\),\s*grab\s*!important/
    );
    expect(globalScss).toMatch(
      /#home-container\[data-debug-active='true'\][\s\S]*data-collage-editing='true'[\s\S]*cursor:\s*var\(--cursor-gabi-grab\),\s*grab\s*!important/
    );
    expect(globalScss).toMatch(
      /is-dragging[\s\S]*cursor:\s*var\(--cursor-gabi-grabbing\),\s*grabbing\s*!important/
    );
    expect(globalScss).toMatch(
      /is-rotating[\s\S]*cursor:\s*var\(--cursor-gabi-grabbing\),\s*grabbing\s*!important/
    );
  });

  it('gates play-mode grab on data-collage-editing in CollageEditable.styles.scss', () => {
    expect(collageStyles).toMatch(
      /collage-editable__inspector\[data-collage-editing='true'\][\s\S]*collage-editable__drag-handle[\s\S]*cursor:\s*var\(--cursor-gabi-grab\),\s*grab/
    );
    expect(collageStyles).toMatch(
      /collage-editable__inspector\[data-collage-editing='true'\][\s\S]*collage-editable__rotate[\s\S]*cursor:\s*var\(--cursor-gabi-grab\),\s*grab/
    );
    expect(collageStyles).not.toMatch(
      /&--interactive\s+\.collage-editable__drag-handle[\s\S]*cursor:[^;]*grab/
    );
    expect(collageStyles).not.toMatch(
      /&--interactive\[data-collage-editing='true'\]\s+\.collage-editable__visual[\s\S]*cursor:[^;]*grab/
    );

    const rotateBlock = collageStyles.match(/&__rotate\s*\{[\s\S]*?\n\s*\}/)?.[0] ?? '';
    expect(rotateBlock).not.toMatch(/cursor:[^;]*grab/);
  });
});
