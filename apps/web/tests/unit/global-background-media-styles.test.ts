import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const repoRoot = resolve(import.meta.dirname, '../..');
const variables = readFileSync(resolve(repoRoot, '../../packages/styles/_variables.scss'), 'utf8');
const mediaAstro = readFileSync(
  resolve(repoRoot, 'src/components/ui/GlobalBackgroundMedia/GlobalBackgroundMedia.astro'),
  'utf8'
);
const layoutAstro = readFileSync(resolve(repoRoot, 'src/layouts/Layout.astro'), 'utf8');

describe('GlobalBackgroundMedia stacking CSS', () => {
  it('does not place the hover background behind the body with a negative z-index', () => {
    const match = variables.match(/\$video-z-index:\s*(-?\d+)/);
    expect(match).not.toBeNull();
    expect(Number(match?.[1])).toBeGreaterThanOrEqual(0);
  });

  it('applies $video-z-index on the persist player and its layout wrapper', () => {
    expect(mediaAstro).toMatch(/z-index:\s*\$video-z-index/);
    expect(layoutAstro).toMatch(/\.global-video[\s\S]*z-index:\s*\$video-z-index/);
    expect(mediaAstro).not.toMatch(/z-index:\s*-1/);
  });

  it('keeps crossorigin=anonymous so hover-luminance can sample without a CORS workaround', () => {
    expect(mediaAstro).toMatch(/<img[\s\S]*?crossorigin="anonymous"/);
  });

  it('preloads directory hover images in CORS mode so they do not poison the player cache', () => {
    const branding = readFileSync(
      resolve(repoRoot, 'src/components/pages-content/Branding/Branding.astro'),
      'utf8'
    );
    const trabalhos = readFileSync(
      resolve(repoRoot, 'src/components/pages-content/Trabalhos/Trabalhos.astro'),
      'utf8'
    );
    for (const source of [branding, trabalhos]) {
      expect(source).toMatch(/rel="preload" as="image"[^>]*crossorigin="anonymous"/);
    }
  });
});
