import { describe, expect, it } from 'vitest';
import {
  archiveFormatsOf,
  DEFAULT_IMAGE_FORMATS,
  imageFormatsOf,
  isShowcaseMedia,
  listArchiveEntries,
  parseArchiveManifest,
  parseShowcaseCase,
  type ShowcaseCase,
} from '../src/index';
import { planArchive } from '../src/ingest/plan-archive.ts';

/** Só as mídias do case (sem os blocos de texto da #348). */
const mediaOf = (entry: ShowcaseCase) => entry.media.filter(isShowcaseMedia);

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

  it('treats a pre-#41 admin key (with extension) as fallback-only', () => {
    // O admin antigo subia um objeto só, `archive/<id>-<stamp>.png`, sem `formats`.
    expect(archiveFormatsOf({ key: 'archive/flor-lq2x9.png' })).toEqual([]);
    expect(archiveFormatsOf({ key: 'archive/flor-lq2x9.JPEG' })).toEqual([]);
    expect(archiveFormatsOf({ key: 'archive/flor' })).toEqual(['avif', 'webp']);
    expect(archiveFormatsOf({ key: 'archive/flor.png', formats: ['webp'] })).toEqual(['webp']);
    const [entry] = listArchiveEntries(
      parseArchiveManifest(archive({ legado: { key: 'archive/legado-lq2x9.png' } }))
    );
    expect(entry.formats).toEqual([]);
  });

  it('accepts formats on Showcase media', () => {
    const parsed = parseShowcaseCase({
      title: 'Langart',
      slug: 'langart',
      category: 'branding',
      media: [{ type: 'image', src: 'showcase/langart-x.png', alt: '', formats: ['webp'] }],
    });
    expect(mediaOf(parsed)[0].formats).toEqual(['webp']);
  });

  it('prune only lists objects that exist for a dropped item', () => {
    const previous = parseArchiveManifest(archive({ admin: { formats: ['webp'] } }));
    const plan = planArchive({
      files: [{ relPath: 'nova.jpg', fileName: 'nova.jpg', width: 10, height: 10 }],
      previous,
    });
    expect(plan.droppedKeys).toEqual(['archive/admin.png', 'archive/admin.webp']);
  });

  it('prune drops a pre-#41 admin key as the single object it is', () => {
    const previous = parseArchiveManifest(
      archive({ legado: { key: 'archive/legado-lq2x9.png', ext: 'png' } })
    );
    const plan = planArchive({
      files: [{ relPath: 'nova.jpg', fileName: 'nova.jpg', width: 10, height: 10 }],
      previous,
    });
    expect(plan.droppedKeys).toEqual(['archive/legado-lq2x9.png']);
  });

  it('merge keeps the formats of an item the folder does not describe', () => {
    const previous = parseArchiveManifest(
      archive({ admin: { key: 'archive/admin-lq2x9', formats: ['webp'] } })
    );
    const plan = planArchive({
      files: [{ relPath: 'nova.jpg', fileName: 'nova.jpg', width: 10, height: 10 }],
      previous,
      mode: 'merge',
    });
    expect(plan.manifest.items.admin?.formats).toEqual(['webp']);
    expect(plan.manifest.items.nova?.formats).toBeUndefined();
    expect(plan.droppedKeys).toEqual([]);
  });
});
