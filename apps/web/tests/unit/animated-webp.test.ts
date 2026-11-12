import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createWebpFrameSource,
  isWebp,
  isWebpUrl,
  MAX_WEBP_SIDE,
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

  it('recusa um VP8X acima do teto antes de dimensionar o canvas', () => {
    expect(() => parseAnimatedWebp(fakeWebp(MAX_WEBP_SIDE + 1, 10, [200]))).toThrow(/teto/);
    expect(() => parseAnimatedWebp(fakeWebp(10, MAX_WEBP_SIDE + 1, [200]))).toThrow(/teto/);
    expect(parseAnimatedWebp(fakeWebp(MAX_WEBP_SIDE, MAX_WEBP_SIDE, [200])).width).toBe(
      MAX_WEBP_SIDE
    );
  });

  it('recusa o que não é WebP', () => {
    const gif = new TextEncoder().encode('GIF89a\0\0\0\0\0\0').buffer;
    expect(isWebp(new Uint8Array(gif))).toBe(false);
    expect(() => parseAnimatedWebp(gif)).toThrow(/RIFF\/WEBP/);
  });

  it('o retrato da Home (#29): 960 × 960, 18 quadros de 200 ms, com alpha', () => {
    const file = readFileSync(resolve(IMAGES, 'gabi.webp'));
    const buffer = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
    const info = parseAnimatedWebp(buffer);
    expect(info.width).toBe(960);
    expect(info.height).toBe(960);
    expect(info.delaysMs).toEqual(Array(18).fill(200));
    // Flags do VP8X: bit de alpha (0x10) e de animação (0x02).
    expect(file[20] & 0x12).toBe(0x12);
  });

  it('o poster é WebP parado com alpha, do mesmo tamanho', () => {
    const file = readFileSync(resolve(IMAGES, 'gabi-poster.webp'));
    const buffer = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
    expect(parseAnimatedWebp(buffer)).toMatchObject({ width: 960, height: 960 });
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

/** `ImageDecoder` falso: cada `decode` fica pendente até o teste resolver. */
function installFakeDecoder(fail: { ready?: boolean; firstFrame?: boolean } = {}) {
  const pending: { frameIndex: number; resolve: () => void; reject: (e: Error) => void }[] = [];
  const frames: { index: number; close: ReturnType<typeof vi.fn> }[] = [];
  let closedDecoder = false;
  class FakeImageDecoder {
    tracks = {
      ready: fail.ready ? Promise.reject(new Error('sem suporte a image/webp')) : Promise.resolve(),
    };
    decode({ frameIndex }: { frameIndex: number }) {
      const image = { index: frameIndex, close: vi.fn() };
      frames.push(image);
      // Só o primeiro `decode(0)` (o que `createWebpFrameSource` aguarda) resolve na hora.
      if (frameIndex === 0 && frames.length === 1) {
        return fail.firstFrame
          ? Promise.reject(new Error('quadro 0 ilegível'))
          : Promise.resolve({ image });
      }
      return new Promise((resolve, reject) => {
        pending.push({ frameIndex, resolve: () => resolve({ image }), reject });
      });
    }
    close() {
      closedDecoder = true;
    }
  }
  vi.stubGlobal('ImageDecoder', FakeImageDecoder);
  return { pending, frames, isClosed: () => closedDecoder };
}

function fakeCtx() {
  const drawn: number[] = [];
  const ctx = {
    clearRect: vi.fn(),
    drawImage: vi.fn((image: { index: number }) => drawn.push(image.index)),
  } as unknown as CanvasRenderingContext2D;
  return { ctx, drawn };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('createWebpFrameSource', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('pinta o quadro 0 na hora: o canvas nunca fica vazio no lugar do poster', async () => {
    const fake = installFakeDecoder();
    const source = await createWebpFrameSource(fakeWebp(8, 8, [200, 200]), (d) => d);
    const { ctx, drawn } = fakeCtx();

    source.draw(ctx, 0);
    expect(drawn).toEqual([0]);
    expect(fake.frames[0]?.close).toHaveBeenCalled();
    expect(source.delaysMs).toEqual([200, 200]);
    source.dispose();
  });

  it('descarta o quadro velho que chega depois do novo e fecha todos', async () => {
    const fake = installFakeDecoder();
    const source = await createWebpFrameSource(fakeWebp(8, 8, [200, 200, 200]), (d) => d);
    const { ctx, drawn } = fakeCtx();

    source.draw(ctx, 1);
    source.draw(ctx, 2);
    fake.pending[1]?.resolve();
    await flush();
    fake.pending[0]?.resolve();
    await flush();

    expect(drawn).toEqual([2]);
    // O quadro 0 pré-decodificado (nunca pintado) fecha no dispose.
    source.dispose();
    for (const frame of fake.frames) {
      expect(frame.close).toHaveBeenCalled();
    }
  });

  it('não pinta depois do dispose e fecha o decodificador', async () => {
    const fake = installFakeDecoder();
    const source = await createWebpFrameSource(fakeWebp(8, 8, [200, 200]), (d) => d);
    const { ctx, drawn } = fakeCtx();

    source.draw(ctx, 1);
    source.dispose();
    fake.pending[0]?.resolve();
    await flush();

    expect(drawn).toEqual([]);
    expect(fake.isClosed()).toBe(true);
    expect(fake.frames.every((f) => f.close.mock.calls.length > 0)).toBe(true);
  });

  it.each([
    ['tracks.ready', { ready: true }],
    ['o decode do quadro 0', { firstFrame: true }],
  ])('fecha o decodificador quando %s rejeita', async (_label, fail) => {
    const fake = installFakeDecoder(fail);
    await expect(createWebpFrameSource(fakeWebp(8, 8, [200]), (d) => d)).rejects.toThrow();
    expect(fake.isClosed()).toBe(true);
  });

  it('fecha o quadro mesmo quando pintar lança erro', async () => {
    const fake = installFakeDecoder();
    const source = await createWebpFrameSource(fakeWebp(8, 8, [200, 200]), (d) => d);
    const ctx = {
      clearRect: vi.fn(),
      drawImage: vi.fn(() => {
        throw new Error('canvas perdido');
      }),
    } as unknown as CanvasRenderingContext2D;
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    source.draw(ctx, 1);
    fake.pending[0]?.resolve();
    await flush();

    expect(fake.frames[1]?.close).toHaveBeenCalled();
    errorSpy.mockRestore();
    source.dispose();
  });
});

describe('GifPlayback com ImageDecoder que não decodifica o WebP', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    document.body.innerHTML = '';
  });

  it('cai no <img> nativo, que toca o WebP, em vez de ficar parado no poster', async () => {
    installFakeDecoder({ ready: true });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(fakeWebp(8, 8, [200, 200]), { status: 200 })
    );

    const host = document.createElement('div');
    const img = document.createElement('img');
    img.setAttribute('src', '/images/gabi-poster.webp');
    img.dataset.gifSrc = '/images/gabi.webp';
    host.appendChild(img);
    document.body.appendChild(host);

    const controller = bindGifPlayback(host, { playing: false });
    controller.setPlaying(true);
    await vi.waitFor(() => expect(img.getAttribute('src')).toBe('/images/gabi.webp'));
    expect(host.querySelector('canvas')).toBeNull();

    controller.setPlaying(false);
    expect(img.getAttribute('src')).toBe('/images/gabi-poster.webp');
    controller.dispose();
  });
});
