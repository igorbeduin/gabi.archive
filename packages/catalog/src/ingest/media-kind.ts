/**
 * File-format rules of the ingest.
 *
 * `ResponsiveImage` asks the browser for `<key>.avif`, then `<key>.webp`, then
 * `<key>.<ext>` with `ext` limited to jpg/png — so every ingested still image
 * has to land in the bucket as three objects. Video and GIF are served as-is.
 */

export type MediaKind = 'image' | 'video' | 'gif';
export type BaseImageExt = 'jpg' | 'png';
export type DerivativeExt = 'webp' | 'avif';

export const DERIVATIVE_EXTS: readonly DerivativeExt[] = ['webp', 'avif'];

const IMAGE_EXTS = new Set(['jpg', 'png', 'webp', 'avif', 'tif', 'tiff']);
const VIDEO_EXTS = new Set(['mp4', 'webm', 'mov']);
const IGNORED_NAMES = new Set(['.ds_store', 'thumbs.db', 'desktop.ini', '__macosx']);

const MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  avif: 'image/avif',
  gif: 'image/gif',
  svg: 'image/svg+xml',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  json: 'application/json; charset=utf-8',
};

export function extOf(fileName: string): string {
  const raw = fileName.split('.').pop()?.toLowerCase() || '';
  return raw === 'jpeg' ? 'jpg' : raw;
}

export function isIgnoredEntry(name: string): boolean {
  const lower = name.toLowerCase();
  return lower.startsWith('.') || lower.startsWith('~') || IGNORED_NAMES.has(lower);
}

export function mediaKindOf(fileName: string): MediaKind | null {
  const ext = extOf(fileName);
  if (ext === 'gif') {
    return 'gif';
  }
  if (VIDEO_EXTS.has(ext)) {
    return 'video';
  }
  if (IMAGE_EXTS.has(ext)) {
    return 'image';
  }
  return null;
}

export function isSupportedMedia(fileName: string): boolean {
  return !isIgnoredEntry(fileName) && mediaKindOf(fileName) !== null;
}

export function mimeOf(ext: string): string {
  return MIME[ext] || 'application/octet-stream';
}

/**
 * Format of the `<img src>` fallback. PNG keeps transparency; everything else
 * (including TIFF and WebP originals) is re-encoded to JPEG.
 */
export function baseImageExtOf(fileName: string): BaseImageExt {
  return extOf(fileName) === 'png' ? 'png' : 'jpg';
}
