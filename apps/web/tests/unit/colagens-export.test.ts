import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  deliverPng,
  drawExport,
  EXPORT_HEIGHT,
  EXPORT_TYPE,
  EXPORT_WIDTH,
  type ExportContext,
  type ExportPlan,
  exportFileName,
  planFromDom,
  renderExportPng,
} from '../../src/components/pages-content/Colagens/colagens-export';

function recordingContext() {
  const calls: (string | number)[][] = [];
  const record =
    (name: string) =>
    (...args: unknown[]) =>
      calls.push([
        name,
        ...args.map((a) => (typeof a === 'number' ? Math.round(a * 100) / 100 : String(a))),
      ]);
  const ctx = {
    save: record('save'),
    restore: record('restore'),
    beginPath: record('beginPath'),
    roundRect: record('roundRect'),
    moveTo: record('moveTo'),
    arcTo: record('arcTo'),
    closePath: record('closePath'),
    clip: record('clip'),
    fillRect: record('fillRect'),
    translate: record('translate'),
    rotate: record('rotate'),
    scale: record('scale'),
    drawImage: record('drawImage'),
    fillStyle: '',
  };
  return { ctx: ctx as unknown as ExportContext & { fillStyle: string }, calls };
}

const plan: ExportPlan = {
  radius: 0.07,
  layers: [
    // Alfinete (camada da folha), depois as peças de baixo para cima.
    {
      src: 'pin',
      box: { x: 0.45, y: -0.03, width: 0.1, height: 0.06 },
      image: { x: 0.45, y: -0.03, width: 0.1, height: 0.06 },
      rotation: 0,
      scale: 1,
    },
    {
      src: 'baixo',
      box: { x: 0.1, y: 0.1, width: 0.4, height: 0.3 },
      image: { x: 0.05, y: 0.05, width: 0.5, height: 0.4 },
      rotation: 0,
      scale: 1,
    },
    {
      src: 'cima',
      box: { x: 0.5, y: 0.5, width: 0.2, height: 0.2 },
      image: { x: 0.5, y: 0.5, width: 0.2, height: 0.2 },
      rotation: 90,
      scale: 2,
    },
  ],
};

describe('drawExport (#36)', () => {
  it('draws a white 2000×3000 sheet clipped to its rounded corners', () => {
    const { ctx, calls } = recordingContext();
    drawExport(ctx, plan, new Map());
    expect(calls).toContainEqual(['roundRect', 0, 0, EXPORT_WIDTH, EXPORT_HEIGHT, 140]);
    expect(calls.findIndex((c) => c[0] === 'clip')).toBeLessThan(
      calls.findIndex((c) => c[0] === 'fillRect')
    );
    expect(calls).toContainEqual(['fillRect', 0, 0, 2000, 3000]);
    expect(ctx.fillStyle).toBe('#ffffff');
  });

  it('draws pin then pieces in plan order, rotated and scaled around the box centre', () => {
    const { ctx, calls } = recordingContext();
    const images = new Map<string, CanvasImageSource>([
      ['pin', 'PIN' as unknown as CanvasImageSource],
      ['baixo', 'BAIXO' as unknown as CanvasImageSource],
      ['cima', 'CIMA' as unknown as CanvasImageSource],
    ]);
    drawExport(ctx, plan, images);
    const draws = calls.filter((c) => c[0] === 'drawImage').map((c) => c[1]);
    expect(draws).toEqual(['PIN', 'BAIXO', 'CIMA']);

    // "cima": caixa centrada em (0.6, 0.6) da folha → (1200, 1800) px.
    const i = calls.findIndex((c) => c[0] === 'drawImage' && c[1] === 'CIMA');
    expect(calls.slice(i - 3, i)).toEqual([
      ['translate', 1200, 1800],
      ['rotate', 1.57],
      ['scale', 2, 2],
    ]);
    expect(calls[i]).toEqual(['drawImage', 'CIMA', -200, -300, 400, 600]);

    // "baixo": o arquivo inteiro passa da caixa (recorte do #34) e é desenhado inteiro.
    const j = calls.findIndex((c) => c[0] === 'drawImage' && c[1] === 'BAIXO');
    expect(calls[j]).toEqual(['drawImage', 'BAIXO', -500, -600, 1000, 1200]);
  });

  it('skips a layer whose image could not be loaded', () => {
    const { ctx, calls } = recordingContext();
    drawExport(ctx, plan, new Map([['cima', 'CIMA' as unknown as CanvasImageSource]]));
    expect(calls.filter((c) => c[0] === 'drawImage').map((c) => c[1])).toEqual(['CIMA']);
  });
});

describe('renderExportPng (#36)', () => {
  afterEach(() => vi.restoreAllMocks());

  it('renders on a fixed 2000×3000 canvas and encodes image/png, loading each source once', async () => {
    const { ctx } = recordingContext();
    const size: number[] = [];
    const canvas = {
      width: 0,
      height: 0,
      getContext: () => ctx,
      toBlob: vi.fn((cb: (blob: Blob | null) => void, type: string) => {
        size.push(canvas.width, canvas.height);
        cb(new Blob(['x'], { type }));
      }),
    };
    const realCreate = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tag: string) =>
      tag === 'canvas' ? (canvas as unknown as HTMLCanvasElement) : realCreate(tag)
    );
    const load = vi.fn(async (src: string) => src as unknown as CanvasImageSource);
    const blob = await renderExportPng(
      { ...plan, layers: [...plan.layers, ...plan.layers.slice(2)] },
      load
    );
    expect(size).toEqual([2000, 3000]);
    // Liberado depois de gerar o PNG.
    expect(canvas.width).toBe(0);
    expect(canvas.toBlob).toHaveBeenCalledWith(expect.any(Function), EXPORT_TYPE);
    expect(blob.type).toBe('image/png');
    expect(load).toHaveBeenCalledTimes(3);
  });
});

describe('exportFileName', () => {
  it('uses gabi-archive-colagem-YYYY-MM-DD.png', () => {
    expect(exportFileName(new Date(2026, 9, 5))).toBe('gabi-archive-colagem-2026-10-05.png');
  });
});

describe('deliverPng (#36)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  function touch(coarse: boolean, share: (data: unknown) => Promise<void>) {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: coarse && query.includes('coarse'),
    }));
    vi.stubGlobal('navigator', { ...navigator, canShare: () => true, share });
  }

  function mockDownload() {
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:x');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    return vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
  }

  const png = () => new Blob(['x'], { type: 'image/png' });

  it('opens the share sheet on a touch device that can share files', async () => {
    const share = vi.fn(async (_data: unknown) => undefined);
    touch(true, share);
    expect(await deliverPng(png(), 'a.png')).toBe('shared');
    const [[data]] = share.mock.calls as unknown as [[{ files: File[] }]];
    const files = data.files;
    expect(files[0]?.name).toBe('a.png');
    expect(files[0]?.type).toBe('image/png');
  });

  it('treats a cancelled share as done, without downloading', async () => {
    touch(true, async () => {
      throw new DOMException('cancel', 'AbortError');
    });
    const click = mockDownload();
    expect(await deliverPng(png(), 'a.png')).toBe('shared');
    expect(click).not.toHaveBeenCalled();
  });

  it('falls back to download when sharing fails (e.g. lost user activation)', async () => {
    touch(true, async () => {
      throw new DOMException('no gesture', 'NotAllowedError');
    });
    const click = mockDownload();
    expect(await deliverPng(png(), 'a.png')).toBe('downloaded');
    expect(click).toHaveBeenCalled();
  });

  it('downloads on desktop, even when the browser could share', async () => {
    const share = vi.fn();
    touch(false, share);
    const click = mockDownload();
    expect(await deliverPng(png(), 'a.png')).toBe('downloaded');
    expect(share).not.toHaveBeenCalled();
    expect(click).toHaveBeenCalled();
  });
});

describe('renderExportPng with a failed image (#36)', () => {
  afterEach(() => vi.restoreAllMocks());

  it('still exports, leaving out the piece whose image failed', async () => {
    const { ctx, calls } = recordingContext();
    const canvas = {
      width: 0,
      height: 0,
      getContext: () => ctx,
      toBlob: (cb: (blob: Blob | null) => void, type: string) => cb(new Blob(['x'], { type })),
    };
    const realCreate = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tag: string) =>
      tag === 'canvas' ? (canvas as unknown as HTMLCanvasElement) : realCreate(tag)
    );
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const load = async (src: string) => {
      if (src === 'baixo') {
        throw new Error('404');
      }
      return src.toUpperCase() as unknown as CanvasImageSource;
    };
    const blob = await renderExportPng(plan, load);
    expect(blob.type).toBe('image/png');
    expect(calls.filter((c) => c[0] === 'drawImage').map((c) => c[1])).toEqual(['PIN', 'CIMA']);
    expect(canvas.width).toBe(0);
  });
});

describe('planFromDom (#36)', () => {
  function rect(x: number, y: number, w: number, h: number) {
    return { x, y, left: x, top: y, width: w, height: h, right: x + w, bottom: y + h } as DOMRect;
  }

  function piece(id: string, z: string, box: [number, number, number, number]) {
    const el = document.createElement('div');
    el.dataset.colagensPiece = id;
    el.dataset.rotation = '0';
    el.dataset.scale = '1';
    el.style.zIndex = z;
    // Como no site (#192): o `<img>` dentro de um `<picture>` com o AVIF, no recorte.
    el.innerHTML = `<div data-colagens-visual><span class="colagens__crop"><picture><source srcset="https://media.test/${id}.avif" type="image/avif"><img src="https://media.test/${id}.png"></picture></span></div>`;
    el.getBoundingClientRect = () => rect(...box);
    const visual = el.querySelector<HTMLElement>('[data-colagens-visual]') as HTMLElement;
    visual.getBoundingClientRect = () => rect(...box);
    const img = el.querySelector('img') as HTMLImageElement;
    const crop = el.querySelector('.colagens__crop') as HTMLElement;
    for (const [node, w, h] of [
      [crop, box[2], box[3]],
      [img, box[2], box[3]],
    ] as const) {
      Object.defineProperty(node, 'offsetWidth', { value: w });
      Object.defineProperty(node, 'offsetHeight', { value: h });
    }
    return el;
  }

  it('nunca desenha a cópia menor: a peça que ainda a mostra entra pelo arquivo inteiro (#696)', () => {
    const root = document.createElement('div');
    const sheet = document.createElement('div');
    sheet.dataset.colagensSheet = '';
    sheet.getBoundingClientRect = () => rect(100, 100, 200, 300);
    const el = piece('ceu', '1', [120, 120, 50, 50]);
    const copies = document.createElement('source');
    copies.dataset.copies = '';
    copies.srcset = 'https://media.test/ceu-120.webp 120w';
    el.querySelector('picture')?.prepend(copies);
    Object.defineProperty(el.querySelector('img'), 'currentSrc', {
      value: 'https://media.test/ceu-120.webp',
    });
    root.append(sheet, el);
    expect(planFromDom(root)?.layers.map((layer) => layer.src)).toEqual([
      'https://media.test/ceu.png',
    ]);
  });

  it('orders pieces by z-index, then DOM order, after the pin; drops pieces off the sheet', () => {
    const root = document.createElement('div');
    const sheet = document.createElement('div');
    sheet.dataset.colagensSheet = '';
    sheet.getBoundingClientRect = () => rect(100, 100, 200, 300);
    sheet.innerHTML = '<img class="colagens__pin" src="https://media.test/pin.png">';
    (sheet.querySelector('img') as HTMLImageElement).getBoundingClientRect = () =>
      rect(190, 90, 20, 20);
    root.append(
      sheet,
      piece('topo', '30', [120, 120, 50, 50]),
      piece('base', '5', [150, 150, 50, 50]),
      piece('meio-a', '10', [130, 200, 50, 50]),
      piece('meio-b', '10', [160, 260, 50, 50]),
      piece('bandeja', '40', [0, 0, 50, 50])
    );
    document.body.append(root);
    const plan = planFromDom(root);
    root.remove();
    expect(plan?.layers.map((layer) => layer.src.split('/').pop())).toEqual([
      'pin.png',
      'base.png',
      'meio-a.png',
      'meio-b.png',
      'topo.png',
    ]);
    // Frações da folha: "base" começa em (150-100)/200 = 0.25, (150-100)/300.
    expect(plan?.layers[1]?.box.x).toBeCloseTo(0.25);
    expect(plan?.layers[1]?.box.y).toBeCloseTo(50 / 300);
    // O recorte (`.colagens__crop`, com o `<img>` dentro de um `<picture>`, #192) dá o tamanho:
    // 50 de 200 de largura e 50 de 300 de altura da folha.
    expect(plan?.layers[1]?.box.width).toBeCloseTo(0.25);
    expect(plan?.layers[1]?.box.height).toBeCloseTo(50 / 300);
  });
});
