import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BACKDROP_MAX_HEIGHT,
  BACKDROP_WIDTH,
  backdropBlur,
  backdropSize,
  drawShowcaseBackdrop,
  videoBackdropTime,
} from '../../src/lib/showcase-backdrop';

describe('backdropSize (#528)', () => {
  it('32 px de largura e a altura proporcional', () => {
    expect(BACKDROP_WIDTH).toBe(32);
    expect(backdropSize({ width: 1920, height: 1200 })).toEqual({ width: 32, height: 20 });
    expect(backdropSize({ width: 843, height: 628 })).toEqual({ width: 32, height: 24 });
    expect(backdropSize({ width: 1080, height: 1920 })).toEqual({ width: 32, height: 57 });
    expect(backdropSize({ width: 8, height: 8 })).toEqual({ width: 32, height: 32 });
  });

  it('uma faixa muito larga ainda tem 1 px de altura', () => {
    expect(backdropSize({ width: 5000, height: 10 })).toEqual({ width: 32, height: 1 });
  });

  it('uma faixa muito alta para em 128 px de altura (BACKDROP_MAX_HEIGHT)', () => {
    expect(BACKDROP_MAX_HEIGHT).toBe(128);
    expect(backdropSize({ width: 1, height: 20000 })).toEqual({ width: 32, height: 128 });
  });

  it('sem medida (imagem quebrada, vídeo sem metadados) não há miniatura', () => {
    expect(backdropSize({ width: 0, height: 0 })).toBeNull();
    expect(backdropSize({ width: Number.NaN, height: 10 })).toBeNull();
    expect(backdropSize({ width: Number.POSITIVE_INFINITY, height: 10 })).toBeNull();
  });
});

describe('backdropBlur (#528)', () => {
  it('os 36 px da tela em px do canvas, pela escala do cover na caixa mais 80 px de cada lado', () => {
    // 1920×950 + 160: o canvas 128×80 (16:10) cobre 2080×1110 com escala max(16,25; 13,875).
    expect(backdropBlur({ width: 128, height: 80 }, { width: 1920, height: 950 })).toBeCloseTo(
      36 / 16.25,
      6
    );
    // Celular 390×844 + 160: escala max(4,3; 12,55) = 12,55 (pela altura).
    expect(backdropBlur({ width: 128, height: 80 }, { width: 390, height: 844 })).toBeCloseTo(
      36 / 12.55,
      6
    );
  });

  it('sem medida, sem desfoque', () => {
    expect(backdropBlur({ width: 0, height: 0 }, { width: 1920, height: 950 })).toBe(0);
  });
});

describe('videoBackdropTime (#528)', () => {
  it('min(1 s, 10% da duração)', () => {
    expect(videoBackdropTime(30)).toBe(1);
    expect(videoBackdropTime(10)).toBe(1);
    expect(videoBackdropTime(2)).toBeCloseTo(0.2, 6);
  });

  it('sem duração conhecida, 1 s', () => {
    expect(videoBackdropTime(Number.NaN)).toBe(1);
    expect(videoBackdropTime(Number.POSITIVE_INFINITY)).toBe(1);
    expect(videoBackdropTime(0)).toBe(1);
  });
});

describe('drawShowcaseBackdrop (#528)', () => {
  type FakeContext = {
    filter: string;
    fillStyle: string;
    drawImage: ReturnType<typeof vi.fn>;
    fillRect: ReturnType<typeof vi.fn>;
  };
  let contexts: Map<HTMLCanvasElement, FakeContext>;
  /** Cada desenho, com o canvas e o `filter` do contexto naquele momento. */
  let calls: { canvas: HTMLCanvasElement; filter: string }[];

  beforeEach(() => {
    contexts = new Map();
    // O jsdom não desenha: um contexto falso por canvas mostra o que é desenhado, onde e quando.
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
      this: HTMLCanvasElement
    ) {
      let context = contexts.get(this);
      if (!context) {
        const created: FakeContext = {
          filter: 'none',
          fillStyle: '',
          drawImage: vi.fn(() => {
            calls.push({ canvas: this, filter: created.filter });
          }),
          fillRect: vi.fn(),
        };
        context = created;
        contexts.set(this, context);
      }
      return context as unknown as CanvasRenderingContext2D;
    } as unknown as HTMLCanvasElement['getContext']);
    calls = [];
    // O jsdom não tem `CanvasRenderingContext2D`: um com `filter` no protótipo (Chrome, Firefox).
    vi.stubGlobal('CanvasRenderingContext2D', { prototype: { filter: 'none' } });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    document.body.innerHTML = '';
  });

  function mediaBox(media: '<img>' | '<video>') {
    const box = document.createElement('div');
    box.className = 'showcase-media';
    box.innerHTML = `<canvas class="showcase-media__backdrop"></canvas>${media}`;
    document.body.append(box);
    stub(box, { clientWidth: 1920, clientHeight: 950 });
    const canvas = box.querySelector('canvas') as HTMLCanvasElement;
    return { box, canvas };
  }

  function stub(element: Element, values: Record<string, number | boolean>) {
    for (const [key, value] of Object.entries(values)) {
      Object.defineProperty(element, key, { configurable: true, value });
    }
  }

  /** Quantas vezes `source` foi desenhada, em qualquer canvas. */
  function drawsOf(source: Element) {
    return [...contexts.values()].flatMap((context) =>
      context.drawImage.mock.calls.filter(([drawn]) => drawn === source)
    ).length;
  }

  it('imagem carregada: a mídia vira uma miniatura de 32 px, uma vez, e nunca de novo', () => {
    const { box, canvas } = mediaBox('<img>');
    const img = box.querySelector('img') as HTMLImageElement;
    stub(img, { complete: true, naturalWidth: 843, naturalHeight: 628 });

    expect(drawShowcaseBackdrop(box)).toBe(true);
    // A mídia: uma vez, na miniatura de 32 × 24.
    expect(drawsOf(img)).toBe(1);
    const thumbCall = [...contexts.values()]
      .flatMap((context) => context.drawImage.mock.calls)
      .find(([drawn]) => drawn === img);
    expect(thumbCall?.slice(1)).toEqual([0, 0, 32, 24]);
    // O canvas visível: 4× a miniatura, um desenho só, já desfocado, saturado e escurecido.
    expect([canvas.width, canvas.height]).toEqual([128, 96]);
    const visible = contexts.get(canvas);
    expect(visible?.drawImage).toHaveBeenCalledTimes(1);
    const blur = 36 / Math.max(2080 / 128, 1110 / 96);
    expect(calls.find((call) => call.canvas === canvas)?.filter).toBe(
      `blur(${blur.toFixed(2)}px) saturate(1.1)`
    );
    expect(visible?.fillStyle).toBe('rgba(0, 0, 0, 0.2)');
    expect(visible?.fillRect).toHaveBeenCalledWith(0, 0, 128, 96);
    expect(canvas.dataset.drawn).toBe('true');

    // Outro `load` (o `srcset` trocou) ou outro resize: nada é redesenhado.
    expect(drawShowcaseBackdrop(box)).toBe(true);
    expect(drawsOf(img)).toBe(1);
    expect(visible?.drawImage).toHaveBeenCalledTimes(1);
  });

  it('imagem ainda carregando ou quebrada: espera', () => {
    const { box, canvas } = mediaBox('<img>');
    const img = box.querySelector('img') as HTMLImageElement;
    stub(img, { complete: false, naturalWidth: 0, naturalHeight: 0 });
    expect(drawShowcaseBackdrop(box)).toBe(false);
    stub(img, { complete: true });
    expect(drawShowcaseBackdrop(box)).toBe(false);
    expect(calls).toHaveLength(0);
    expect(canvas.dataset.drawn).toBeUndefined();
  });

  it('vídeo: só depois de tocar até min(1 s, 10% da duração), e uma vez só', () => {
    const { box, canvas } = mediaBox('<video>');
    const video = box.querySelector('video') as HTMLVideoElement;
    stub(video, {
      readyState: HTMLMediaElement.HAVE_ENOUGH_DATA,
      duration: 2,
      currentTime: 0,
      videoWidth: 1920,
      videoHeight: 1200,
    });

    // O primeiro quadro (costuma ser preto) não serve.
    expect(drawShowcaseBackdrop(box)).toBe(false);
    stub(video, { currentTime: 0.1 });
    expect(drawShowcaseBackdrop(box)).toBe(false);
    expect(calls).toHaveLength(0);

    stub(video, { currentTime: 0.25 });
    expect(drawShowcaseBackdrop(box)).toBe(true);
    expect(drawsOf(video)).toBe(1);
    expect([canvas.width, canvas.height]).toEqual([128, 80]);

    // O vídeo continua tocando (e dá a volta no loop): nenhum redesenho.
    stub(video, { currentTime: 1.9 });
    drawShowcaseBackdrop(box);
    stub(video, { currentTime: 0.5 });
    drawShowcaseBackdrop(box);
    expect(drawsOf(video)).toBe(1);
    expect(contexts.get(canvas)?.drawImage).toHaveBeenCalledTimes(1);
  });

  it('vídeo sem quadro decodificado: espera', () => {
    const { box } = mediaBox('<video>');
    const video = box.querySelector('video') as HTMLVideoElement;
    stub(video, {
      readyState: HTMLMediaElement.HAVE_METADATA,
      duration: 20,
      currentTime: 3,
      videoWidth: 1920,
      videoHeight: 1080,
    });
    expect(drawShowcaseBackdrop(box)).toBe(false);
    expect(calls).toHaveLength(0);
  });

  it('Safari (sem `filter` no contexto 2D): o desfoque vai fixo no estilo do canvas', () => {
    vi.stubGlobal('CanvasRenderingContext2D', { prototype: {} });
    const { box, canvas } = mediaBox('<img>');
    const img = box.querySelector('img') as HTMLImageElement;
    stub(img, { complete: true, naturalWidth: 843, naturalHeight: 628 });

    expect(drawShowcaseBackdrop(box)).toBe(true);
    expect(calls.every((call) => call.filter === 'none')).toBe(true);
    expect(canvas.style.filter).toBe('blur(36px) saturate(1.1)');
    // O escurecimento continua nos pixels, e a mídia é desenhada uma vez só.
    expect(contexts.get(canvas)?.fillRect).toHaveBeenCalledWith(0, 0, 128, 96);
    expect(drawsOf(img)).toBe(1);
  });

  it('no Chrome e no Firefox, nenhum `filter` no estilo do canvas', () => {
    const { box, canvas } = mediaBox('<img>');
    const img = box.querySelector('img') as HTMLImageElement;
    stub(img, { complete: true, naturalWidth: 843, naturalHeight: 628 });
    expect(drawShowcaseBackdrop(box)).toBe(true);
    expect(canvas.style.filter).toBe('');
    // As ampliações intermediárias e o canvas visível usam a suavização alta.
    expect(contexts.size).toBe(3);
    for (const context of contexts.values()) {
      expect((context as { imageSmoothingQuality?: string }).imageSmoothingQuality).toBe('high');
    }
  });

  it('mídia muito alta: miniatura, cópias e canvas seguem o teto de altura', () => {
    const { box, canvas } = mediaBox('<img>');
    const img = box.querySelector('img') as HTMLImageElement;
    stub(img, { complete: true, naturalWidth: 1, naturalHeight: 20000 });
    expect(drawShowcaseBackdrop(box)).toBe(true);
    const sizes = [...contexts.keys()].map((element) => [element.width, element.height]);
    expect(sizes).toEqual(
      expect.arrayContaining([
        [32, 128],
        [64, 256],
        [128, 512],
      ])
    );
    expect([canvas.width, canvas.height]).toEqual([128, 512]);
  });

  it('caixa sem o canvas (bloco de texto, markup antigo): não faz nada', () => {
    const box = document.createElement('div');
    box.innerHTML = '<img>';
    expect(drawShowcaseBackdrop(box)).toBe(false);
    expect(calls).toHaveLength(0);
  });
});
