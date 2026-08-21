import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const repoRoot = resolve(import.meta.dirname, '../..');
const gifPlaybackAstro = readFileSync(
  resolve(repoRoot, 'src/components/ui/GifPlayback/GifPlayback.astro'),
  'utf8'
);
const collageStyles = readFileSync(
  resolve(repoRoot, 'src/components/ui/CollageEditable/CollageEditable.styles.scss'),
  'utf8'
);

describe('GifPlayback poster sizing CSS', () => {
  it('sizes slotted poster img to wrapper width before canvas mounts', () => {
    const styleBlock = gifPlaybackAstro.match(/<style[\s\S]*?<\/style>/)?.[0] ?? '';
    expect(styleBlock).toMatch(/:global\(img\)\s*\{[\s\S]*width:\s*100%/);
    expect(styleBlock).toMatch(/:global\(img\)\s*\{[\s\S]*height:\s*auto/);
    expect(styleBlock).toMatch(/:global\(\.gif-playback__canvas\)\s*\{[\s\S]*width:\s*100%/);
  });

  it('keeps polaroid collage piece on width-driven aspect sizing', () => {
    const polaroidBlock =
      collageStyles.match(/\.collage__polaroid\.collage-editable\s*\{[\s\S]*?\n\}/)?.[0] ?? '';
    expect(polaroidBlock).toMatch(/\.gif-playback\s*\{[\s\S]*width:\s*100%/);
    expect(polaroidBlock).toMatch(/height:\s*auto/);
  });
});
