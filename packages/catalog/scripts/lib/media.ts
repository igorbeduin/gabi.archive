import { spawn } from 'node:child_process';
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import sharp, { type Sharp } from 'sharp';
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

/**
 * O `ffmpeg` do sistema (Homebrew, apt), ou o de `FFMPEG_PATH`. O pacote `ffmpeg-static` saiu
 * do repositório (#761): o script de instalação dele baixava o binário do GitHub sem checksum.
 */
export function resolveFfmpegBin(env: NodeJS.ProcessEnv = process.env): string {
  return env.FFMPEG_PATH?.trim() || 'ffmpeg';
}

/** Mensagem do erro de spawn: sem o binário (ENOENT), diz como instalar ou apontar o `ffmpeg`. */
export function ffmpegSpawnError(bin: string, error: NodeJS.ErrnoException): Error {
  if (error.code === 'ENOENT') {
    return new Error(
      `ffmpeg não encontrado (${bin}). O ingest de vídeo usa o ffmpeg do sistema: instale-o (macOS: brew install ffmpeg; Debian/Ubuntu: apt install ffmpeg) ou aponte FFMPEG_PATH para o binário.`
    );
  }
  return error;
}

const posterCache = new Map<string, Buffer>();

function runFfmpeg(args: string[]): Promise<{ code: number; stdout: Buffer }> {
  const bin = resolveFfmpegBin();
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    const chunks: Buffer[] = [];
    child.stdout.on('data', (chunk: Buffer) => {
      chunks.push(chunk);
    });
    child.on('error', (error) => reject(ffmpegSpawnError(bin, error)));
    child.on('close', (code) => {
      resolve({ code: code ?? 1, stdout: Buffer.concat(chunks) });
    });
  });
}

async function measureImage(absPath: string): Promise<{ width?: number; height?: number }> {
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

async function measureVideo(absPath: string): Promise<{ width?: number; height?: number }> {
  try {
    const poster = await extractVideoPoster(absPath);
    const metadata = await sharp(poster).metadata();
    if (metadata.width && metadata.height) {
      return { width: metadata.width, height: metadata.height };
    }
    return {};
  } catch {
    return {};
  }
}

/** First decoded frame as PNG bytes. The `.mp4` itself never becomes an R2 object. */
export async function extractVideoPoster(absPath: string): Promise<Buffer> {
  const cached = posterCache.get(absPath);
  if (cached) {
    return cached;
  }
  const { code, stdout } = await runFfmpeg([
    '-hide_banner',
    '-loglevel',
    'error',
    '-i',
    absPath,
    '-frames:v',
    '1',
    '-f',
    'image2pipe',
    '-vcodec',
    'png',
    'pipe:1',
  ]);
  if (code !== 0 || stdout.length === 0) {
    throw new Error(`ffmpeg could not extract a poster from ${absPath}`);
  }
  posterCache.set(absPath, stdout);
  return stdout;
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
    const kind = mediaKindOf(entry.name);
    if (kind === 'image' || kind === 'video') {
      const { width, height } =
        kind === 'video' ? await measureVideo(absPath) : await measureImage(absPath);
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

async function encodeSharpPipeline(pipeline: Sharp, targetExt: string): Promise<Buffer> {
  if (targetExt === 'webp') {
    return pipeline.webp({ quality: 82 }).toBuffer();
  }
  if (targetExt === 'avif') {
    return pipeline.avif({ quality: 55 }).toBuffer();
  }
  if (targetExt === 'png') {
    return pipeline.png({ compressionLevel: 9 }).toBuffer();
  }
  return pipeline
    .flatten({ background: '#ffffff' })
    .jpeg({ quality: 86, mozjpeg: true })
    .toBuffer();
}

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

  if (mediaKindOf(file.fileName) === 'video') {
    const poster = await extractVideoPoster(file.absPath);
    let pipeline = sharp(poster, { failOn: 'none' });
    if (file.rawWidth && maxWidth && file.rawWidth > maxWidth) {
      pipeline = pipeline.resize({ width: maxWidth, withoutEnlargement: true });
    }
    return { body: await encodeSharpPipeline(pipeline, targetExt), contentType };
  }

  if (mediaKindOf(file.fileName) !== 'image') {
    // GIF (and anything else the planner asked to copy) stays as-is.
    return { body: await readFile(file.absPath), contentType };
  }

  let pipeline = sharp(file.absPath, { failOn: 'none' }).rotate();
  if (file.rawWidth && maxWidth && file.rawWidth > maxWidth) {
    pipeline = pipeline.resize({ width: maxWidth, withoutEnlargement: true });
  }

  return { body: await encodeSharpPipeline(pipeline, targetExt), contentType };
}
