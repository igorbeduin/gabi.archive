import { describe, expect, it, vi } from 'vitest';
import { versionedObjectStem } from '../../src/lib/media-keys';
import { uploadStill } from '../../src/lib/still-upload';

/** #41 — o admin publica fallback + derivado e devolve só o que subiu. */
function deps(encoded: Blob | null, failOn?: string) {
  const keys: string[] = [];
  return {
    keys,
    upload: vi.fn(async (_file: File, key: string) => {
      if (key === failOn) {
        throw new Error('upload failed');
      }
      keys.push(key);
    }),
    encode: vi.fn(async () => encoded),
  };
}

const png = new File([new Uint8Array([1, 2, 3])], 'flor.png', { type: 'image/png' });
const webpBlob = new Blob([new Uint8Array([4])], { type: 'image/webp' });

describe('uploadStill', () => {
  it('uploads the fallback and a WebP derivative', async () => {
    const d = deps(webpBlob);
    const formats = await uploadStill(png, 'archive/flor-abc', 'png', d);
    expect(formats).toEqual(['webp']);
    expect(d.keys).toEqual(['archive/flor-abc.png', 'archive/flor-abc.webp']);
    const [derivative] = d.upload.mock.calls[1];
    expect(derivative.type).toBe('image/webp');
  });

  it('publishes only the fallback when the browser cannot encode WebP', async () => {
    const d = deps(null);
    expect(await uploadStill(png, 'archive/flor-abc', 'png', d)).toEqual([]);
    expect(d.keys).toEqual(['archive/flor-abc.png']);
  });

  it('does not re-encode a WebP or AVIF original', async () => {
    const d = deps(webpBlob);
    const webp = new File([new Uint8Array([1])], 'flor.webp', { type: 'image/webp' });
    expect(await uploadStill(webp, 'archive/flor-abc', 'webp', d)).toEqual([]);
    expect(d.encode).not.toHaveBeenCalled();
    expect(d.keys).toEqual(['archive/flor-abc.webp']);
  });

  it('keeps the fallback when the derivative upload fails', async () => {
    const d = deps(webpBlob, 'archive/flor-abc.webp');
    expect(await uploadStill(png, 'archive/flor-abc', 'png', d)).toEqual([]);
    expect(d.keys).toEqual(['archive/flor-abc.png']);
  });

  it('fails when the fallback itself cannot be uploaded', async () => {
    const d = deps(webpBlob, 'archive/flor-abc.png');
    await expect(uploadStill(png, 'archive/flor-abc', 'png', d)).rejects.toThrow();
  });
});

describe('versionedObjectStem', () => {
  it('builds an extension-less versioned key', () => {
    expect(versionedObjectStem('archive', 'Flor Rosa')).toMatch(/^archive\/flor-rosa-[a-z0-9]+$/);
  });
});
