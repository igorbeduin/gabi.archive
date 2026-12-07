import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  areHoverRegionsDark,
  isHoverBackgroundDark,
  resetHoverLuminanceCache,
  SAMPLE_FETCH_TIMEOUT_MS,
  sampleSourceRect,
} from '../../src/lib/hover-luminance';

/**
 * Amostra do hover sem decodificar a mídia no thread principal (#656).
 *
 * `drawImage(<img>)` força o `Decode LazyPixelRef` síncrono da imagem inteira. A amostra tem de
 * vir de um `ImageBitmap` criado do arquivo (`fetch` + `createImageBitmap(blob)`), decodificado
 * fora do thread principal, e só depois ir para o canvas.
 */

/** Base de mídia do teste num host reservado (`.test`, RFC 6761). */
const MEDIA_BASE = 'https://media.example.test';
const SRC = `${MEDIA_BASE}/hover/langart.jpg`;
const S2_STUDIO = `${MEDIA_BASE}/hover/s2-studio.webp`;
const OPTIONS = {
  viewWidth: 1920,
  viewHeight: 1080,
  region: { x: 1700, y: 16, width: 180, height: 28 },
};
const RECT_A = sampleSourceRect({ naturalWidth: 1920, naturalHeight: 1080 }, OPTIONS);
const DRAW_A = [RECT_A.sx, RECT_A.sy, RECT_A.sw, RECT_A.sh, 0, 0, 16, 16];

type Rgb = [number, number, number];
type DrawCall = { source: unknown; args: number[] };
type FakeBitmap = { width: number; height: number; close: () => void };

const BLACK: Rgb = [0, 0, 0];
const LIGHT: Rgb = [242, 242, 242];

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

/** Uma volta completa de microtasks e timers, para as promessas encadeadas andarem. */
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

const okFetch = () => vi.fn(async () => new Response(new Blob(['jpeg'])));

/** Um `fetch` que nunca responde, mas respeita o `signal`, como o do navegador. */
const stalledFetch = () =>
  vi.fn(
    (_url: string, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () =>
          reject(new DOMException('prazo', 'TimeoutError'))
        );
      })
  );

/** Imagens que a amostra carrega por conta própria (`loadCorsImage`) carregam na hora, 1920×1080. */
function loadImagesAs1920x1080() {
  vi.spyOn(HTMLImageElement.prototype, 'naturalWidth', 'get').mockReturnValue(1920);
  vi.spyOn(HTMLImageElement.prototype, 'naturalHeight', 'get').mockReturnValue(1080);
  vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(true);
  vi.spyOn(HTMLImageElement.prototype, 'src', 'set').mockImplementation(function (
    this: HTMLImageElement,
    value: string
  ) {
    this.setAttribute('src', value);
    setTimeout(() => this.onload?.(new Event('load')), 0);
  });
}

describe('hover-luminance fora do thread principal (#656)', () => {
  let img: HTMLImageElement;
  let draws: DrawCall[];
  /** Cor de cada fonte desenhada (bitmap ou `<img>`); o resto é preto. */
  let colors: Map<unknown, Rgb>;

  const bitmapOf = (color: Rgb = BLACK, width = 1920, height = 1080): FakeBitmap => {
    const bitmap = { width, height, close: vi.fn() };
    colors.set(bitmap, color);
    return bitmap;
  };

  beforeEach(() => {
    draws = [];
    colors = new Map();
    // O `<img>` do fundo já carregado: é ele que a amostra reaproveita.
    img = document.createElement('img');
    img.id = 'global-bg-video';
    img.setAttribute('src', SRC);
    // Próprias do elemento (e graváveis): os testes de corrida trocam a mídia do fundo.
    Object.defineProperty(img, 'complete', { value: true, writable: true });
    Object.defineProperty(img, 'naturalWidth', { value: 1920, writable: true });
    Object.defineProperty(img, 'naturalHeight', { value: 1080, writable: true });
    document.body.append(img);
    vi.stubEnv('PUBLIC_MEDIA_BASE_URL', MEDIA_BASE);

    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => {
      let last: unknown;
      return {
        clearRect: () => {},
        drawImage: (source: unknown, ...args: number[]) => {
          last = source;
          draws.push({ source, args });
        },
        getImageData: (_x: number, _y: number, w: number, h: number) => {
          const color = colors.get(last) ?? BLACK;
          const data = new Uint8ClampedArray(w * h * 4);
          for (let i = 0; i < data.length; i += 4) {
            data.set([...color, 255], i);
          }
          return { data };
        },
      };
    }) as unknown as HTMLCanvasElement['getContext']);
  });

  afterEach(() => {
    vi.useRealTimers();
    img.remove();
    resetHoverLuminanceCache();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('decodifica a mídia do arquivo, orientada, antes de desenhar no canvas', async () => {
    const bitmap = bitmapOf();
    const decode = deferred<FakeBitmap>();
    const fetchMock = okFetch();
    const createImageBitmapMock = vi.fn(() => decode.promise);
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('createImageBitmap', createImageBitmapMock);

    const result = isHoverBackgroundDark(SRC, OPTIONS);

    // Nada vai para o canvas enquanto o bitmap não fica pronto.
    await vi.waitFor(() => expect(createImageBitmapMock).toHaveBeenCalledTimes(1));
    expect(draws).toEqual([]);

    decode.resolve(bitmap);
    await expect(result).resolves.toBe(true);

    expect(fetchMock).toHaveBeenCalledWith(
      SRC,
      expect.objectContaining({ mode: 'cors', signal: expect.any(AbortSignal) })
    );
    const [source, options] = createImageBitmapMock.mock.calls[0] as unknown as [unknown, unknown];
    expect(source).toBeInstanceOf(Blob);
    expect(options).toEqual({ imageOrientation: 'from-image' });

    // O `<img>` nunca vai para o `drawImage` (seria a decodificação síncrona).
    expect(draws).toEqual([{ source: bitmap, args: DRAW_A }]);
    expect(bitmap.close).toHaveBeenCalledTimes(1);
  });

  it('classifica um fundo claro como light pelo mesmo caminho', async () => {
    vi.stubGlobal('fetch', okFetch());
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn(async () => bitmapOf(LIGHT))
    );

    await expect(isHoverBackgroundDark(SRC, OPTIONS)).resolves.toBe(false);
    expect(draws).toHaveLength(1);
    expect(draws[0]?.source).not.toBe(img);
  });

  it('sem createImageBitmap, cai no drawImage do <img>', async () => {
    vi.stubGlobal('createImageBitmap', undefined);
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await expect(isHoverBackgroundDark(SRC, OPTIONS)).resolves.toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(draws).toEqual([{ source: img, args: DRAW_A }]);
  });

  it('se o fetch falha (CORS, rede), cai no drawImage do <img>', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch');
      })
    );
    const createImageBitmapMock = vi.fn();
    vi.stubGlobal('createImageBitmap', createImageBitmapMock);

    await expect(isHoverBackgroundDark(SRC, OPTIONS)).resolves.toBe(true);
    expect(createImageBitmapMock).not.toHaveBeenCalled();
    expect(draws).toEqual([{ source: img, args: DRAW_A }]);
  });

  it('se o formato não decodifica em bitmap, cai no drawImage do <img>', async () => {
    vi.stubGlobal('fetch', okFetch());
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn(async () => {
        throw new DOMException('formato', 'InvalidStateError');
      })
    );

    await expect(isHoverBackgroundDark(SRC, OPTIONS)).resolves.toBe(true);
    expect(draws).toEqual([{ source: img, args: DRAW_A }]);
  });

  it('bitmap com outras dimensões (orientação do EXIF, outro arquivo): cai no <img>', async () => {
    const rotated = bitmapOf(LIGHT, 1080, 1920);
    vi.stubGlobal('fetch', okFetch());
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn(async () => rotated)
    );

    await expect(isHoverBackgroundDark(SRC, OPTIONS)).resolves.toBe(true);
    expect(draws).toEqual([{ source: img, args: DRAW_A }]);
    expect(rotated.close).toHaveBeenCalledTimes(1);
  });

  /** `AbortSignal.timeout` sobre o `setTimeout` que os timers falsos controlam (o do Node não é). */
  function fakeTimeoutSignal() {
    return vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms: number) => {
      const controller = new AbortController();
      setTimeout(() => controller.abort(new DOMException('prazo', 'TimeoutError')), ms);
      return controller.signal;
    });
  }

  /** Tira `AbortSignal.timeout` (e, com `controller: false`, o `AbortController`) durante `run`. */
  async function withoutTimeoutApi(run: () => Promise<void>, { controller = true } = {}) {
    const original = AbortSignal.timeout;
    const setApi = (value: unknown) =>
      Object.defineProperty(AbortSignal, 'timeout', { value, configurable: true, writable: true });
    setApi(undefined);
    if (!controller) {
      vi.stubGlobal('AbortController', undefined);
    }
    try {
      await run();
    } finally {
      setApi(original);
    }
  }

  it('fetch que não responde: aos 1500 ms, a amostra cai no drawImage do <img>', async () => {
    // O prazo decidido na revisão da #656.
    expect(SAMPLE_FETCH_TIMEOUT_MS).toBe(1500);
    vi.useFakeTimers();
    const timeout = fakeTimeoutSignal();
    const createImageBitmapMock = vi.fn();
    vi.stubGlobal('fetch', stalledFetch());
    vi.stubGlobal('createImageBitmap', createImageBitmapMock);

    const result = isHoverBackgroundDark(SRC, OPTIONS);
    await vi.advanceTimersByTimeAsync(1499);
    expect(timeout).toHaveBeenCalledWith(SAMPLE_FETCH_TIMEOUT_MS);
    expect(draws).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);

    await expect(result).resolves.toBe(true);
    expect(createImageBitmapMock).not.toHaveBeenCalled();
    expect(draws).toEqual([{ source: img, args: DRAW_A }]);
  });

  it('sem AbortSignal.timeout, o prazo vem de um AbortController', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', stalledFetch());
    vi.stubGlobal('createImageBitmap', vi.fn());

    await withoutTimeoutApi(async () => {
      const result = isHoverBackgroundDark(SRC, OPTIONS);
      await vi.advanceTimersByTimeAsync(1499);
      expect(draws).toEqual([]);
      await vi.advanceTimersByTimeAsync(1);

      await expect(result).resolves.toBe(true);
      expect(draws).toEqual([{ source: img, args: DRAW_A }]);
    });
  });

  it('no ramo do AbortController, a amostra que responde a tempo limpa o timer do prazo', async () => {
    vi.useFakeTimers();
    const bitmap = bitmapOf();
    vi.stubGlobal('fetch', okFetch());
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn(async () => bitmap)
    );

    await withoutTimeoutApi(async () => {
      await expect(isHoverBackgroundDark(SRC, OPTIONS)).resolves.toBe(true);
      expect(draws).toEqual([{ source: bitmap, args: DRAW_A }]);
      expect(vi.getTimerCount()).toBe(0);
    });
  });

  it('sem as APIs do prazo, a amostra vai para o drawImage do <img> (não para false)', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('createImageBitmap', vi.fn());

    await withoutTimeoutApi(
      async () => {
        await expect(isHoverBackgroundDark(SRC, OPTIONS)).resolves.toBe(true);
        expect(fetchMock).not.toHaveBeenCalled();
        expect(draws).toEqual([{ source: img, args: DRAW_A }]);
      },
      { controller: false }
    );
  });

  it('hovers seguidos na mesma mídia compartilham uma única decodificação', async () => {
    const fetchMock = okFetch();
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn(async () => bitmapOf())
    );

    const [a, b] = await Promise.all([
      isHoverBackgroundDark(SRC, OPTIONS),
      isHoverBackgroundDark(SRC, OPTIONS),
    ]);
    expect([a, b]).toEqual([true, true]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    // E o resultado fica no cache para o próximo hover.
    await expect(isHoverBackgroundDark(SRC, OPTIONS)).resolves.toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('quando a mídia não carrega, quem espera a mesma amostra recebe false', async () => {
    img.remove();
    // Sem o `<img>` do fundo, a amostra carrega a mídia por conta própria, e aqui ela falha.
    vi.spyOn(HTMLImageElement.prototype, 'src', 'set').mockImplementation(function (
      this: HTMLImageElement
    ) {
      setTimeout(() => this.onerror?.(new Event('error')), 0);
    });
    const src = `${MEDIA_BASE}/hover/sumiu.jpg`;

    const results = await Promise.allSettled([
      isHoverBackgroundDark(src, OPTIONS),
      isHoverBackgroundDark(src, OPTIONS),
    ]);
    expect(results).toEqual([
      { status: 'fulfilled', value: false },
      { status: 'fulfilled', value: false },
    ]);
    expect(draws).toEqual([]);
  });

  it('só faz fetch na base de mídia do site; outro host vai para o fallback', async () => {
    const other = 'https://outro.example.test/hover/langart.jpg';
    img.setAttribute('src', other);
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('createImageBitmap', vi.fn());

    await expect(isHoverBackgroundDark(other, OPTIONS)).resolves.toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(draws).toEqual([{ source: img, args: DRAW_A }]);
  });

  // Corrida da revisão: o `#global-bg-video` é vivo e troca de mídia (A → B) enquanto a mídia A
  // decodifica. A amostra de A usa o retângulo de A e não grava B na chave de A.
  function swapBackgroundToS2Studio() {
    img.setAttribute('src', S2_STUDIO);
    Object.assign(img, { naturalWidth: 1440, naturalHeight: 1080 });
    // B é clara: desenhar o elemento daria `light`, e não o `dark` de A.
    colors.set(img, LIGHT);
  }

  it('fundo troca de mídia durante a decodificação: amostra A com o retângulo de A', async () => {
    const bitmapA = bitmapOf(BLACK);
    const decode = deferred<FakeBitmap>();
    const fetchMock = okFetch();
    const createImageBitmapMock = vi.fn(() => decode.promise);
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('createImageBitmap', createImageBitmapMock);

    const result = isHoverBackgroundDark(SRC, OPTIONS);
    await vi.waitFor(() => expect(createImageBitmapMock).toHaveBeenCalledTimes(1));
    swapBackgroundToS2Studio();
    decode.resolve(bitmapA);

    await expect(result).resolves.toBe(true);
    expect(fetchMock).toHaveBeenCalledWith(SRC, expect.anything());
    expect(draws).toEqual([{ source: bitmapA, args: DRAW_A }]);
    // O cache de A guardou o resultado de A (escuro): o próximo hover de A não amostra de novo.
    await expect(isHoverBackgroundDark(SRC, OPTIONS)).resolves.toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('fundo troca de mídia antes do fallback: não desenha o elemento (que já mostra B)', async () => {
    loadImagesAs1920x1080();
    let rejectFetch: ((error: Error) => void) | undefined;
    vi.stubGlobal(
      'fetch',
      vi.fn(
        () =>
          new Promise<Response>((_resolve, reject) => {
            rejectFetch = reject;
          })
      )
    );
    vi.stubGlobal('createImageBitmap', vi.fn());

    const result = isHoverBackgroundDark(SRC, OPTIONS);
    await vi.waitFor(() => expect(rejectFetch).toBeTypeOf('function'));
    swapBackgroundToS2Studio();
    rejectFetch?.(new TypeError('Failed to fetch'));

    await expect(result).resolves.toBe(true);
    expect(draws).toHaveLength(1);
    const drawn = draws[0]?.source as HTMLImageElement;
    expect(drawn).not.toBe(img);
    expect(drawn.getAttribute('src')).toBe(SRC);
    expect(draws[0]?.args).toEqual(DRAW_A);
  });

  it('uma amostra de antes do reset não grava no cache nem apaga a amostra nova', async () => {
    const decodes: Array<(bitmap: FakeBitmap) => void> = [];
    const fetchMock = okFetch();
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn(
        () =>
          new Promise((resolve) => {
            decodes.push(resolve);
          })
      )
    );

    const before = isHoverBackgroundDark(SRC, OPTIONS);
    await vi.waitFor(() => expect(decodes).toHaveLength(1));
    resetHoverLuminanceCache();
    const after = isHoverBackgroundDark(SRC, OPTIONS);
    await vi.waitFor(() => expect(decodes).toHaveLength(2));

    decodes[0]?.(bitmapOf(BLACK));
    await expect(before).resolves.toBe(true);
    // A amostra nova continua em andamento e é compartilhada (sem 3º fetch).
    const shared = isHoverBackgroundDark(SRC, OPTIONS);
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(2);

    decodes[1]?.(bitmapOf(LIGHT));
    await expect(after).resolves.toBe(false);
    await expect(shared).resolves.toBe(false);
    // E o cache guarda a amostra nova, não a de antes do reset.
    await expect(isHoverBackgroundDark(SRC, OPTIONS)).resolves.toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('uma decodificação só responde cada controle pela sua região (#757)', async () => {
    // Fileira do canto no celular (393×727) sobre a Langart: o "voltar" no creme, a casinha e o
    // globo no preto. A cor de cada região vem do retângulo de origem desenhado (`sx`).
    const view = { viewWidth: 393, viewHeight: 727 };
    const voltar = { x: 232, y: 19, width: 54, height: 20 };
    const casinha = { x: 297, y: 16, width: 26, height: 26 };
    const globo = { x: 335, y: 16, width: 42, height: 26 };
    const creme = sampleSourceRect(
      { naturalWidth: 1920, naturalHeight: 1080 },
      {
        ...view,
        region: voltar,
      }
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => {
      let sx = Number.NaN;
      return {
        clearRect: () => {},
        drawImage: (source: unknown, ...args: number[]) => {
          sx = args[0] ?? Number.NaN;
          draws.push({ source, args });
        },
        getImageData: (_x: number, _y: number, w: number, h: number) => {
          const color = sx === creme.sx ? LIGHT : BLACK;
          const data = new Uint8ClampedArray(w * h * 4);
          for (let i = 0; i < data.length; i += 4) {
            data.set([...color, 255], i);
          }
          return { data };
        },
      };
    }) as unknown as HTMLCanvasElement['getContext']);
    const fetchMock = okFetch();
    const createImageBitmapMock = vi.fn(async () => bitmapOf());
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('createImageBitmap', createImageBitmapMock);

    await expect(
      areHoverRegionsDark(SRC, { ...view, regions: [voltar, casinha, globo] })
    ).resolves.toEqual([false, true, true]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(createImageBitmapMock).toHaveBeenCalledTimes(1);
    expect(draws).toHaveLength(3);
    // Um canvas só para as três regiões.
    expect(HTMLCanvasElement.prototype.getContext).toHaveBeenCalledTimes(1);

    // Cada região fica no cache: a do "voltar" sozinha não decodifica de novo.
    await expect(isHoverBackgroundDark(SRC, { ...view, region: voltar })).resolves.toBe(false);
    expect(createImageBitmapMock).toHaveBeenCalledTimes(1);
  });
});
