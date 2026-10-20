import { describe, expect, it } from 'vitest';
import {
  DEFAULT_IMAGE_FORMATS,
  imageFormatsOf,
  listArchiveEntries,
  parseArchiveManifest,
  parseShowcaseCase,
} from '../src/index';
import { planArchive } from '../src/ingest/plan-archive.ts';

/** #41 — o manifesto diz quais derivados existem ao lado de cada still. */
function archive(items: Record<string, Record<string, unknown>>) {
  return {
    version: 1,
    catalog: 'archive',
    order: Object.keys(items),
    items: Object.fromEntries(
      Object.entries(items).map(([id, extra]) => [
        id,
        {
          id,
          key: `archive/${id}`,
          alt: id,
          title: id,
          date: '2026',
          width: 10,
          height: 10,
          ext: 'png',
          ...extra,
        },
      ])
    ),
  };
}

describe('image formats', () => {
  it('defaults to both derivatives when the field is absent', () => {
    expect(imageFormatsOf(undefined)).toEqual(['avif', 'webp']);
    expect(DEFAULT_IMAGE_FORMATS).toEqual(['avif', 'webp']);
  });

  it('keeps an explicit empty list (fallback only)', () => {
    expect(imageFormatsOf([])).toEqual([]);
  });

  it('accepts only avif/webp in the archive schema', () => {
    expect(() => parseArchiveManifest(archive({ a: { formats: ['webp'] } }))).not.toThrow();
    expect(() => parseArchiveManifest(archive({ a: { formats: ['jpg'] } }))).toThrow();
  });

  it('listArchiveEntries exposes the formats, defaulting old items', () => {
    const entries = listArchiveEntries(
      parseArchiveManifest(
        archive({ antiga: {}, admin: { formats: ['webp'] }, nua: { formats: [] } })
      )
    );
    expect(entries.map((entry) => entry.formats)).toEqual([['avif', 'webp'], ['webp'], []]);
  });

  it('accepts formats on Showcase media', () => {
    const parsed = parseShowcaseCase({
      title: 'Langart',
      slug: 'langart',
      category: 'branding',
      media: [{ type: 'image', src: 'showcase/langart-x.png', alt: '', formats: ['webp'] }],
    });
    expect(parsed.media[0].formats).toEqual(['webp']);
  });

  it('prune only lists objects that exist for a dropped item', () => {
    const previous = parseArchiveManifest(archive({ admin: { formats: ['webp'] } }));
    const plan = planArchive({
      files: [{ relPath: 'nova.jpg', fileName: 'nova.jpg', width: 10, height: 10 }],
      previous,
    });
    expect(plan.droppedKeys).toEqual(['archive/admin.png', 'archive/admin.webp']);
  });
});
