import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import {
  extOf,
  isIgnoredEntry,
  isSupportedMedia,
  mediaKindOf,
  mimeOf,
} from '../../src/ingest/media-kind.ts';
import type { SourceFile } from '../../src/ingest/types.ts';

/**
 * Filesystem side of the ingest: walk a source folder, measure images and
 * produce the bytes for each planned object.
 */

export const DEFAULT_MAX_WIDTH = 2400;

export type ScannedFile = SourceFile & {
  absPath: string;
  /** Dimensions of the file on disk, before the width cap. */
  rawWidth?: number;
  rawHeight?: number;
};

export function cappedSize(
  width: number,
  height: number,
  maxWidth: number
): { width: number; height: number } {
  if (!maxWidth || width <= maxWidth) {
    return { width, height };
  }
  return { width: maxWidth, height: Math.max(1, Math.round((height * maxWidth) / width)) };
}

async function measure(absPath: string): Promise<{ width?: number; height?: number }> {
  try {
    const metadata = await sharp(absPath).metadata();
    // Sharp reports the pre-rotation size; EXIF orientations 5-8 swap the axes.
    const swap = typeof metadata.orientation === 'number' && metadata.orientation >= 5;
    const width = swap ? metadata.height : metadata.width;
    const height = swap ? metadata.width : metadata.height;
    return { width, height };
  } catch {
    return {};
  }
}

/** Lists every supported media file under `root`, recursing into subfolders. */
export async function scanMedia(
  root: string,
  options: { maxWidth?: number; relativeTo?: string } = {}
): Promise<ScannedFile[]> {
  const maxWidth = options.maxWidth ?? DEFAULT_MAX_WIDTH;
  const base = options.relativeTo || root;
  const found: ScannedFile[] = [];

  const entries = await readdir(root, { withFileTypes: true });
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (isIgnoredEntry(entry.name)) {
      continue;
    }
    const absPath = path.join(root, entry.name);
    if (entry.isDirectory()) {
      found.push(...(await scanMedia(absPath, { maxWidth, relativeTo: base })));
      continue;
    }
    if (!entry.isFile() || !isSupportedMedia(entry.name)) {
      continue;
    }
    const relPath = path.relative(base, absPath).split(path.sep).join('/');
    const file: ScannedFile = { relPath, fileName: entry.name, absPath };
    if (mediaKindOf(entry.name) === 'image') {
      const { width, height } = await measure(absPath);
      if (width && height) {
        const capped = cappedSize(width, height, maxWidth);
        file.rawWidth = width;
        file.rawHeight = height;
        file.width = capped.width;
        file.height = capped.height;
      }
    }
    found.push(file);
  }

  return found;
}

export async function directoryExists(dir: string): Promise<boolean> {
  try {
    return (await stat(dir)).isDirectory();
  } catch {
    return false;
  }
}

/** True when the bytes on disk can be uploaded as they are. */
export function canCopyVerbatim(file: ScannedFile, key: string, maxWidth: number): boolean {
  if (extOf(file.fileName) !== extOf(key)) {
    return false;
  }
  if (mediaKindOf(file.fileName) !== 'image') {
    return true;
  }
  return !file.rawWidth || file.rawWidth <= maxWidth;
}

export type ObjectBody = { body: Uint8Array; contentType: string };

export async function encodeObject(
  file: ScannedFile,
  key: string,
  maxWidth: number
): Promise<ObjectBody> {
  const targetExt = extOf(key);
  const contentType = mimeOf(targetExt);

  if (canCopyVerbatim(file, key, maxWidth)) {
    return { body: await readFile(file.absPath), contentType };
  }

  if (mediaKindOf(file.fileName) !== 'image') {
    // Video and GIF are never re-encoded here; the planner only asks for copies.
    return { body: await readFile(file.absPath), contentType };
  }

  let pipeline = sharp(file.absPath, { failOn: 'none' }).rotate();
  if (file.rawWidth && maxWidth && file.rawWidth > maxWidth) {
    pipeline = pipeline.resize({ width: maxWidth, withoutEnlargement: true });
  }

  if (targetExt === 'webp') {
    pipeline = pipeline.webp({ quality: 82 });
  } else if (targetExt === 'avif') {
    pipeline = pipeline.avif({ quality: 55 });
  } else if (targetExt === 'png') {
    pipeline = pipeline.png({ compressionLevel: 9 });
  } else {
    pipeline = pipeline.flatten({ background: '#ffffff' }).jpeg({ quality: 86, mozjpeg: true });
  }

  return { body: await pipeline.toBuffer(), contentType };
}
