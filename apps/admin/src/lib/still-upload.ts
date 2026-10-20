import type { ImageFormat } from '@gabi/catalog';

/** Same ceiling the ingest uses for derivatives (`--max-width`). */
export const WEBP_MAX_WIDTH = 2400;
const WEBP_QUALITY = 0.86;

/**
 * Re-encodes a still as WebP in the browser. Returns null when the browser has
 * no WebP encoder: `toBlob` then silently hands back a PNG.
 */
export async function encodeWebp(file: Blob, maxWidth = WEBP_MAX_WIDTH): Promise<Blob | null> {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, maxWidth / bitmap.width);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      bitmap.close();
      return null;
    }
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/webp', WEBP_QUALITY)
    );
    return blob?.type === 'image/webp' ? blob : null;
  } catch {
    return null;
  }
}

export interface StillUploadDeps {
  upload: (file: File, key: string) => Promise<unknown>;
  encode: (file: File) => Promise<Blob | null>;
}

/**
 * Publishes a still the way `ResponsiveImage` reads it: the fallback at
 * `<stem>.<ext>` plus whatever derivative the browser could produce. Returns
 * the derivatives that really exist, to be stored as the item's `formats` — a
 * `<source>` pointing at a missing object breaks the image (#41).
 *
 * AVIF is left to the ingest: browsers do not encode it reliably.
 */
export async function uploadStill(
  file: File,
  stem: string,
  ext: string,
  deps: StillUploadDeps
): Promise<ImageFormat[]> {
  await deps.upload(file, `${stem}.${ext}`);
  if (ext === 'webp' || ext === 'avif') {
    return [];
  }
  const webp = await deps.encode(file);
  if (!webp) {
    return [];
  }
  try {
    const name = `${stem.split('/').pop() || 'still'}.webp`;
    await deps.upload(new File([webp], name, { type: 'image/webp' }), `${stem}.webp`);
    return ['webp'];
  } catch {
    // The fallback is already up; an image without derivative still renders.
    return [];
  }
}
