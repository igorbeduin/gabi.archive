import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { homeImageSizes } from '../../src/components/pages-content/Home/components/HomeSection/home-fit';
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

  it('a flor da polaroid (#545) é WebP animado com o tamanho, os quadros e os tempos do GIF', () => {
    const file = readFileSync(resolve(IMAGES, 'flores.webp'));
    const buffer = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
    const info = parseAnimatedWebp(buffer);
    // O mesmo recorte do `flores.gif` e do poster: 420 × 525, 22 quadros a 10 fps (o 3º dura 200 ms).
    expect(info).toMatchObject({ width: 420, height: 525 });
    expect(info.delaysMs).toEqual([100, 100, 200, ...Array(19).fill(100)]);
    // Flags do VP8X: alpha (0x10) e animação (0x02), como no retrato.
    expect(file[20] & 0x12).toBe(0x12);
  });

  it('o poster de DPR 1 (#390) é WebP parado com alpha, com metade do tamanho', () => {
    const file = readFileSync(resolve(IMAGES, 'gabi-poster-480.webp'));
    const buffer = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
    expect(parseAnimatedWebp(buffer)).toMatchObject({ width: 480, height: 480, delaysMs: [0] });
    expect(file[20] & 0x10).toBe(0x10);
    expect(file.byteLength).toBeLessThan(readFileSync(resolve(IMAGES, 'gabi-poster.webp')).length);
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

  it('tira o srcset e o sizes do poster enquanto toca e os devolve ao parar (#390)', () => {
    const srcset = '/images/gabi-poster-480.webp 480w, /images/gabi-poster.webp 960w';
    // O `sizes` do retrato na Home, pela mesma conta do componente (#769).
    const sizes = homeImageSizes(869.42);
    const host = document.createElement('div');
    const img = document.createElement('img');
    img.setAttribute('src', '/images/gabi-poster.webp');
    img.setAttribute('srcset', srcset);
    img.setAttribute('sizes', sizes);
    img.dataset.gifSrc = '/images/gabi.webp';
    host.appendChild(img);
    document.body.appendChild(host);

    const controller = bindGifPlayback(host, { playing: false });

    controller.setPlaying(true);
    expect(img.getAttribute('src')).toBe('/images/gabi.webp');
    expect(img.hasAttribute('srcset')).toBe(false);
    expect(img.hasAttribute('sizes')).toBe(false);

    controller.setPlaying(false);
    expect(img.getAttribute('src')).toBe('/images/gabi-poster.webp');
    expect(img.getAttribute('srcset')).toBe(srcset);
    expect(img.getAttribute('sizes')).toBe(sizes);

    controller.setPlaying(true);
    controller.dispose();
    expect(img.getAttribute('srcset')).toBe(srcset);
    expect(img.getAttribute('sizes')).toBe(sizes);
  });
});

/** `ImageDecoder` falso: cada `decode` fica pendente até o teste resolver. */
function installFakeDecoder(
  fail: { ready?: boolean; firstFrame?: boolean; reopen?: boolean; syncThrows?: number } = {}
) {
  const pending: { frameIndex: number; resolve: () => void; reject: (e: Error) => void }[] = [];
  const frames: { index: number; close: ReturnType<typeof vi.fn> }[] = [];
  let closedDecoder = false;
  let instances = 0;
  class FakeImageDecoder {
    constructor() {
      instances += 1;
      if (fail.reopen && instances > 1) {
        throw new Error('sem memória para outro decodificador');
      }
    }
    tracks = {
      ready: fail.ready ? Promise.reject(new Error('sem suporte a image/webp')) : Promise.resolve(),
    };
    decode({ frameIndex }: { frameIndex: number }) {
      // `syncThrows`: os próximos N `decode` depois do quadro 0 lançam na hora, sem promise (#482).
      if (frames.length > 0 && (fail.syncThrows ?? 0) > 0) {
        fail.syncThrows = (fail.syncThrows ?? 0) - 1;
        throw new Error('decodificador falhou na hora');
      }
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

  it('quadro 0 pré-decodificado sem tamanho não limpa o canvas e é fechado (#545)', async () => {
    const fake = installFakeDecoder();
    const source = await createWebpFrameSource(fakeWebp(8, 8, [200, 200]), (d) => d);
    const { ctx, drawn } = fakeCtx();
    Object.assign(fake.frames[0] ?? {}, { displayWidth: 0, displayHeight: 0 });

    source.draw(ctx, 0);
    expect(ctx.clearRect).not.toHaveBeenCalled();
    expect(drawn).toEqual([]);
    expect(fake.frames[0]?.close).toHaveBeenCalled();
    source.dispose();
  });

  it('com um decode lento, deixa no máximo um em voo e decodifica só o último pedido (#390)', async () => {
    const fake = installFakeDecoder();
    const source = await createWebpFrameSource(fakeWebp(8, 8, [200, 200, 200, 200]), (d) => d);
    const { ctx, drawn } = fakeCtx();

    source.draw(ctx, 1);
    source.draw(ctx, 2);
    source.draw(ctx, 3);
    // Os pedidos 2 e 3 chegaram com o 1 em voo: nenhum decode novo.
    expect(fake.pending.map((p) => p.frameIndex)).toEqual([1]);

    fake.pending[0]?.resolve();
    await flush();
    // O 1 já não é o pedido: não pinta, e o último pedido (3) vai ao decodificador; o 2, nunca.
    expect(drawn).toEqual([]);
    expect(fake.pending.map((p) => p.frameIndex)).toEqual([1, 3]);

    fake.pending[1]?.resolve();
    await flush();
    expect(drawn).toEqual([3]);
    expect(fake.pending).toHaveLength(2);

    // Sem decode em voo, o próximo pedido vai direto ao decodificador.
    source.draw(ctx, 2);
    expect(fake.pending.map((p) => p.frameIndex)).toEqual([1, 3, 2]);
    fake.pending[2]?.resolve();
    await flush();
    expect(drawn).toEqual([3, 2]);

    source.dispose();
    for (const frame of fake.frames) {
      expect(frame.close).toHaveBeenCalled();
    }
  });

  it('segue para o último pedido mesmo quando o decode em voo falha', async () => {
    const fake = installFakeDecoder();
    const source = await createWebpFrameSource(fakeWebp(8, 8, [200, 200, 200]), (d) => d);
    const { ctx, drawn } = fakeCtx();
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    source.draw(ctx, 1);
    source.draw(ctx, 2);
    fake.pending[0]?.reject(new Error('quadro corrompido'));
    await flush();
    expect(fake.pending.map((p) => p.frameIndex)).toEqual([1, 2]);

    fake.pending[1]?.resolve();
    await flush();
    expect(drawn).toEqual([2]);
    errorSpy.mockRestore();
    source.dispose();
  });

  it('segue para o último pedido mesmo quando o decode lança erro síncrono (#482)', async () => {
    const fake = installFakeDecoder({ syncThrows: 1 });
    const source = await createWebpFrameSource(fakeWebp(8, 8, [200, 200, 200]), (d) => d);
    const { ctx, drawn } = fakeCtx();
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    // O erro não sobe para o laço de animação: vai para o log, como o da promise rejeitada.
    expect(() => source.draw(ctx, 1)).not.toThrow();
    source.draw(ctx, 2);
    await flush();
    expect(errorSpy).toHaveBeenCalledTimes(1);
    expect(errorSpy.mock.calls[0]?.[0]).toMatch(/falha ao decodificar/);
    // A fila não ficou presa: o último pedido (2) foi ao decodificador e é pintado.
    expect(fake.pending.map((p) => p.frameIndex)).toEqual([2]);
    fake.pending[0]?.resolve();
    await flush();
    expect(drawn).toEqual([2]);

    // E o pedido seguinte vai direto ao decodificador.
    source.draw(ctx, 1);
    expect(fake.pending.map((p) => p.frameIndex)).toEqual([2, 1]);
    errorSpy.mockRestore();
    source.dispose();
  });

  it('não pede outro quadro depois do dispose', async () => {
    const fake = installFakeDecoder();
    const source = await createWebpFrameSource(fakeWebp(8, 8, [200, 200, 200]), (d) => d);
    const { ctx, drawn } = fakeCtx();

    source.draw(ctx, 1);
    source.draw(ctx, 2);
    source.dispose();
    fake.pending[0]?.resolve();
    await flush();

    expect(fake.pending).toHaveLength(1);
    expect(drawn).toEqual([]);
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

  it('fecha o quadro 0 pré-decodificado mesmo quando pintá-lo lança erro', async () => {
    const fake = installFakeDecoder();
    const source = await createWebpFrameSource(fakeWebp(8, 8, [200, 200]), (d) => d);
    const ctx = {
      clearRect: vi.fn(),
      drawImage: vi.fn(() => {
        throw new Error('canvas perdido');
      }),
    } as unknown as CanvasRenderingContext2D;

    expect(() => source.draw(ctx, 0)).toThrow('canvas perdido');
    expect(fake.frames[0]?.close).toHaveBeenCalled();
    source.dispose();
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
    // O erro do canvas tem mensagem própria, separada da falha de decodificação, e não reabre o
    // decodificador (isso é só para o quadro 0 × 0 do Firefox, #545).
    expect(errorSpy).toHaveBeenCalledTimes(1);
    expect(errorSpy.mock.calls[0]?.[0]).toMatch(/falha ao pintar/);
    expect(fake.isClosed()).toBe(false);
    expect(fake.pending).toHaveLength(1);
    errorSpy.mockRestore();
    source.dispose();
  });

  it('quadro quebrado na volta do loop (Firefox): decodifica de novo num decodificador novo (#545)', async () => {
    const fake = installFakeDecoder();
    const source = await createWebpFrameSource(fakeWebp(8, 8, [200, 200, 200]), (d) => d);
    const { ctx, drawn } = fakeCtx();
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    source.draw(ctx, 0);
    source.draw(ctx, 2);
    fake.pending[0]?.resolve();
    await flush();

    // A volta do loop: o 0 de novo, agora pedido ao decodificador, que o entrega quebrado (0 × 0,
    // como o Firefox). O canvas não é limpo: fica no quadro 2 até o decodificador novo.
    source.draw(ctx, 0);
    Object.assign(fake.frames[2] ?? {}, { displayWidth: 0, displayHeight: 0 });
    const clearsBefore = vi.mocked(ctx.clearRect).mock.calls.length;
    fake.pending[1]?.resolve();
    await flush();

    expect(ctx.clearRect).toHaveBeenCalledTimes(clearsBefore);
    expect(fake.frames[2]?.close).toHaveBeenCalled();
    expect(fake.isClosed()).toBe(true);
    expect(fake.pending.map((p) => p.frameIndex)).toEqual([2, 0, 0]);
    fake.pending[2]?.resolve();
    await flush();

    expect(drawn).toEqual([0, 2, 0]);
    expect(errorSpy).not.toHaveBeenCalled();
    errorSpy.mockRestore();
    source.dispose();
  });
});

describe('createWebpFrameSource: decodificador que não reabre', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('se o decodificador novo não abre, para de decodificar e registra o erro (#545)', async () => {
    const fake = installFakeDecoder({ reopen: true });
    const source = await createWebpFrameSource(fakeWebp(8, 8, [200, 200]), (d) => d);
    const { ctx, drawn } = fakeCtx();
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    source.draw(ctx, 0);
    source.draw(ctx, 1);
    Object.assign(fake.frames[1] ?? {}, { displayWidth: 0, displayHeight: 0 });
    fake.pending[0]?.resolve();
    await flush();

    expect(errorSpy).toHaveBeenCalledTimes(1);
    expect(errorSpy.mock.calls[0]?.[0]).toMatch(/falha ao reabrir o decodificador/);
    // Nenhum pedido depois disso, nem nos próximos quadros.
    source.draw(ctx, 0);
    source.draw(ctx, 1);
    expect(fake.pending).toHaveLength(1);
    expect(drawn).toEqual([0]);
    errorSpy.mockRestore();
    source.dispose();
  });
});

describe('GifPlayback com ImageDecoder', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    document.body.innerHTML = '';
  });

  it('avança no tempo de cada quadro, sem pedir um quadro da tela a cada vsync (#545)', async () => {
    const fake = installFakeDecoder();
    const { ctx } = fakeCtx();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx);
    const raf = vi.fn(() => 0);
    vi.stubGlobal('requestAnimationFrame', raf);
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(fakeWebp(8, 8, [60, 60, 400, 60]), { status: 200 })
    );

    const host = document.createElement('div');
    const img = document.createElement('img');
    img.setAttribute('src', '/images/flores-poster.webp');
    img.dataset.gifSrc = '/images/flores.webp';
    host.appendChild(img);
    document.body.appendChild(host);

    // Decodifica parado e só então liga o relógio falso: com o relógio real, numa máquina
    // carregada o timer dos 60 ms dispara depois dos 120 ms, o relógio pula do quadro 0 para o 2
    // e o 1 nunca é pedido (#907).
    const controller = bindGifPlayback(host, { playing: false, lazy: false });
    await vi.waitFor(() => expect(host.querySelector('canvas')).not.toBeNull());
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    try {
      controller.setPlaying(true);

      // O quadro 1 é pedido ao decodificador quando o quadro 0 acaba (60 ms), pelo relógio.
      await vi.advanceTimersByTimeAsync(59);
      expect(controller.getFrameIndex()).toBe(0);
      expect(fake.pending.map((p) => p.frameIndex)).toEqual([]);
      await vi.advanceTimersByTimeAsync(1);
      expect(controller.getFrameIndex()).toBe(1);
      expect(fake.pending.map((p) => p.frameIndex)).toEqual([1]);
      await vi.advanceTimersByTimeAsync(60);
      expect(controller.getFrameIndex()).toBe(2);
      expect(raf).not.toHaveBeenCalled();

      // Parado, o relógio não avança mais: o quadro atual fica (tocando, o 2 viraria 3 em 400 ms).
      controller.setPlaying(false);
      await vi.advanceTimersByTimeAsync(500);
      expect(controller.getFrameIndex()).toBe(2);
    } finally {
      controller.dispose();
      vi.useRealTimers();
    }
  });

  it('a pausa guarda o tempo já corrido do quadro: 150 ms + pausa + 150 ms passam de um quadro de 200 ms (#545)', async () => {
    installFakeDecoder();
    const { ctx } = fakeCtx();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx);
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(fakeWebp(8, 8, [200, 200, 200]), { status: 200 })
    );

    const host = document.createElement('div');
    const img = document.createElement('img');
    img.setAttribute('src', '/images/gabi-poster.webp');
    img.dataset.gifSrc = '/images/gabi.webp';
    host.appendChild(img);
    document.body.appendChild(host);

    // Decodifica parado (sem relógio) e só depois liga o relógio falso, para medir o tempo exato.
    const controller = bindGifPlayback(host, { playing: false, lazy: false });
    await vi.waitFor(() => expect(host.querySelector('canvas')).not.toBeNull());
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    try {
      controller.setPlaying(true);
      await vi.advanceTimersByTimeAsync(150);
      expect(controller.getFrameIndex()).toBe(0);

      // Como o retrato e a flor com a aba oculta: param e voltam a tocar ao voltar a aba (até a
      // #845, o retrato fazia isso a cada sessão de scroll).
      controller.setPlaying(false);
      controller.setPlaying(true);
      await vi.advanceTimersByTimeAsync(150);
      expect(controller.getFrameIndex()).toBe(1);
    } finally {
      controller.dispose();
      vi.useRealTimers();
    }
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
