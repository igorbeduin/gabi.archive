import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  isWebp,
  isWebpUrl,
  parseAnimatedWebp,
} from '../../src/components/ui/GifPlayback/animated-webp';
import { bindGifPlayback } from '../../src/components/ui/GifPlayback/gif-playback';

const IMAGES = resolve(import.meta.dirname, '../../public/images');

/** Monta um WebP mínimo só com os chunks que o parser lê (sem dados de imagem válidos). */
function fakeWebp(width: number, height: number, durations: number[]): ArrayBuffer {
  const chunk = (type: string, payload: number[]) => {
    const size = payload.length;
    const bytes = [...type].map((c) => c.charCodeAt(0));
    bytes.push(size & 0xff, (size >> 8) & 0xff, (size >> 16) & 0xff, 0, ...payload);
    if (size % 2) {
      bytes.push(0);
    }
    return bytes;
  };
  const u24 = (n: number) => [n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff];
  const vp8x = chunk('VP8X', [0x12, 0, 0, 0, ...u24(width - 1), ...u24(height - 1)]);
  const frames = durations.flatMap((d) =>
    chunk('ANMF', [...u24(0), ...u24(0), ...u24(width - 1), ...u24(height - 1), ...u24(d), 0, 1])
  );
  const body = [...'WEBP'].map((c) => c.charCodeAt(0)).concat(vp8x, frames);
  const riff = [...'RIFF'].map((c) => c.charCodeAt(0)).concat([...u24(body.length), 0], body);
  return new Uint8Array(riff).buffer;
}

describe('parseAnimatedWebp', () => {
  it('lê o tamanho do VP8X e a duração de cada ANMF (inclusive chunk de tamanho ímpar)', () => {
    const info = parseAnimatedWebp(fakeWebp(945, 945, [200, 200, 120]));
    expect(info).toEqual({ width: 945, height: 945, delaysMs: [200, 200, 120] });
  });

  it('WebP parado (sem ANMF) vira um quadro só', () => {
    expect(parseAnimatedWebp(fakeWebp(10, 20, [])).delaysMs).toEqual([0]);
  });

  it('recusa o que não é WebP', () => {
    const gif = new TextEncoder().encode('GIF89a\0\0\0\0\0\0').buffer;
    expect(isWebp(new Uint8Array(gif))).toBe(false);
    expect(() => parseAnimatedWebp(gif)).toThrow(/RIFF\/WEBP/);
  });

  it('o retrato da Home (#29): 945 × 945, 18 quadros de 200 ms, com alpha', () => {
    const file = readFileSync(resolve(IMAGES, 'gabi.webp'));
    const buffer = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
    const info = parseAnimatedWebp(buffer);
    expect(info.width).toBe(945);
    expect(info.height).toBe(945);
    expect(info.delaysMs).toEqual(Array(18).fill(200));
    // Flags do VP8X: bit de alpha (0x10) e de animação (0x02).
    expect(file[20] & 0x12).toBe(0x12);
  });

  it('o poster é WebP parado com alpha, do mesmo tamanho', () => {
    const file = readFileSync(resolve(IMAGES, 'gabi-poster.webp'));
    const buffer = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
    expect(parseAnimatedWebp(buffer)).toMatchObject({ width: 945, height: 945 });
    expect(file[20] & 0x10).toBe(0x10);
  });
});

describe('isWebpUrl', () => {
  it('reconhece .webp com query ou hash', () => {
    expect(isWebpUrl('/images/gabi.webp')).toBe(true);
    expect(isWebpUrl('/images/gabi.WEBP?v=2')).toBe(true);
    expect(isWebpUrl('/images/gabi.webp#x')).toBe(true);
    expect(isWebpUrl('/images/flores.gif')).toBe(false);
    expect(isWebpUrl('/images/gabi.webp.gif')).toBe(false);
  });
});

describe('GifPlayback com WebP sem ImageDecoder', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('toca no próprio <img> e volta ao poster ao parar, sem baixar nem decodificar', () => {
    expect(typeof (globalThis as { ImageDecoder?: unknown }).ImageDecoder).toBe('undefined');

    const host = document.createElement('div');
    const img = document.createElement('img');
    img.setAttribute('src', '/images/gabi-poster.webp');
    img.dataset.gifSrc = '/images/gabi.webp';
    host.appendChild(img);
    document.body.appendChild(host);

    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const controller = bindGifPlayback(host, { playing: false });

    controller.setPlaying(true);
    expect(img.getAttribute('src')).toBe('/images/gabi.webp');
    expect(host.dataset.gifPlaying).toBe('true');

    controller.setPlaying(false);
    expect(img.getAttribute('src')).toBe('/images/gabi-poster.webp');
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(host.querySelector('canvas')).toBeNull();

    controller.setPlaying(true);
    controller.dispose();
    expect(img.getAttribute('src')).toBe('/images/gabi-poster.webp');
  });
});
