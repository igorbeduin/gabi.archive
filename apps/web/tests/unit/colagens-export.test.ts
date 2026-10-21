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
    const canvas = {
      width: 0,
      height: 0,
      getContext: () => ctx,
      toBlob: vi.fn((cb: (blob: Blob | null) => void, type: string) =>
        cb(new Blob(['x'], { type }))
      ),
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
    expect(canvas.width).toBe(2000);
    expect(canvas.height).toBe(3000);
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
  afterEach(() => vi.restoreAllMocks());

  function setPointer(coarse: boolean) {
    window.matchMedia = ((query: string) => ({
      matches: coarse && query.includes('coarse'),
    })) as never;
  }

  it('opens the share sheet on a touch device that can share files', async () => {
    setPointer(true);
    const share = vi.fn(async () => undefined);
    Object.assign(navigator, { canShare: () => true, share });
    const result = await deliverPng(new Blob(['x'], { type: 'image/png' }), 'a.png');
    expect(result).toBe('shared');
    const files = (share.mock.calls[0] as unknown as [{ files: File[] }])[0].files;
    expect(files[0]?.name).toBe('a.png');
    expect(files[0]?.type).toBe('image/png');
  });

  it('downloads on desktop, even when the browser could share', async () => {
    setPointer(false);
    const share = vi.fn();
    Object.assign(navigator, { canShare: () => true, share });
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);
    const result = await deliverPng(new Blob(['x'], { type: 'image/png' }), 'a.png');
    expect(result).toBe('downloaded');
    expect(share).not.toHaveBeenCalled();
    expect(click).toHaveBeenCalled();
  });
});
