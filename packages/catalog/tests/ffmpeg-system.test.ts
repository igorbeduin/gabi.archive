import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { extractVideoPoster, ffmpegSpawnError, resolveFfmpegBin } from '../scripts/lib/media.ts';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

function readJson(relPath: string): Record<string, unknown> {
  return JSON.parse(readFileSync(path.join(repoRoot, relPath), 'utf8'));
}

describe('ffmpeg do sistema no lugar do ffmpeg-static (#761)', () => {
  const original = process.env.FFMPEG_PATH;

  afterEach(() => {
    if (original === undefined) {
      delete process.env.FFMPEG_PATH;
    } else {
      process.env.FFMPEG_PATH = original;
    }
  });

  it('nenhum package.json nem o lockfile trazem o ffmpeg-static', () => {
    for (const file of [
      'package.json',
      'packages/catalog/package.json',
      'apps/web/package.json',
      'apps/admin/package.json',
      'packages/styles/package.json',
    ]) {
      expect(readFileSync(path.join(repoRoot, file), 'utf8'), file).not.toContain('ffmpeg-static');
    }
    const lock = readJson('package-lock.json') as { packages: Record<string, unknown> };
    const entries = Object.keys(lock.packages).filter((key) => key.includes('ffmpeg-static'));
    expect(entries).toEqual([]);
    expect(JSON.stringify(lock)).not.toContain('ffmpeg-static');
  });

  it('usa o ffmpeg do PATH, ou o de FFMPEG_PATH', () => {
    expect(resolveFfmpegBin({})).toBe('ffmpeg');
    expect(resolveFfmpegBin({ FFMPEG_PATH: '' })).toBe('ffmpeg');
    expect(resolveFfmpegBin({ FFMPEG_PATH: '   ' })).toBe('ffmpeg');
    expect(resolveFfmpegBin({ FFMPEG_PATH: '/opt/homebrew/bin/ffmpeg' })).toBe(
      '/opt/homebrew/bin/ffmpeg'
    );
  });

  it('sem o binário, o erro diz como instalar ou apontar o ffmpeg', () => {
    const enoent = Object.assign(new Error('spawn ffmpeg ENOENT'), { code: 'ENOENT' });
    const message = ffmpegSpawnError('ffmpeg', enoent).message;
    expect(message).toContain('ffmpeg não encontrado (ffmpeg)');
    expect(message).toContain('brew install ffmpeg');
    expect(message).toContain('FFMPEG_PATH');

    const other = Object.assign(new Error('spawn EACCES'), { code: 'EACCES' });
    expect(ffmpegSpawnError('ffmpeg', other)).toBe(other);
  });

  it('extrair o poster sem ffmpeg falha com a mensagem de instalação', async () => {
    process.env.FFMPEG_PATH = path.join(repoRoot, 'nao-existe', 'ffmpeg-761');
    await expect(
      extractVideoPoster(path.join(repoRoot, 'nao-existe', 'video.mp4'))
    ).rejects.toThrow(/ffmpeg não encontrado .*FFMPEG_PATH/);
  });
});
