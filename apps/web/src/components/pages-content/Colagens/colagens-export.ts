/**
 * Exportação da prancheta do `/colagens` como PNG (#36).
 *
 * Desenha a partir do estado das peças (caixa, giro, escala, camada), não por
 * screenshot do DOM: `html2canvas` lida mal com `transform`. Decisões de
 * 21/10/2026: PNG de resolução fixa (2000×3000, a folha 2:3), só a folha
 * branca + alfinete + peças, sem título, recortado na borda da folha (cantos
 * arredondados respeitados), sem marca d'água.
 *
 * #798: o alfinete passa da borda de cima da folha e saía cortado. A área salva
 * sobe só o bastante para caber o alfinete inteiro (mais uma margem): a folha
 * continua 2000×3000, e o canvas ganha uma faixa transparente em cima, como os
 * cantos arredondados. O alfinete é desenhado fora do clip da folha; as peças
 * continuam recortadas por ela.
 */

import { originalSrc } from './colagens-original';

export const EXPORT_WIDTH = 2000;
export const EXPORT_HEIGHT = 3000;
export const EXPORT_TYPE = 'image/png';
export const SHEET_COLOR = '#ffffff';
/** Margem acima do topo do alfinete, em fração da altura da folha (30 px de 3000). */
export const PIN_MARGIN = 0.01;
/** Teto da faixa de cima, em fração da altura da folha: um `top` absurdo não vira um canvas enorme. */
export const MAX_TOP = 0.2;

/** Retângulo em frações da folha (0–1; fora da folha dá < 0 ou > 1). */
export type SheetRect = { x: number; y: number; width: number; height: number };

/**
 * Uma camada a desenhar: o retângulo é a caixa sem giro; `image` é onde o
 * arquivo inteiro fica dentro dela (o PNG das peças passa da caixa, que é só o
 * desenho visível — #34).
 */
export type ExportLayer = {
  src: string;
  box: SheetRect;
  image: SheetRect;
  rotation: number;
  scale: number;
  /** Fora do clip da folha: o alfinete, que passa da borda de cima (#798). */
  unclipped?: boolean;
};

export type ExportPlan = {
  /** Raio dos cantos, em fração da largura da folha. */
  radius: number;
  /**
   * Faixa acima da folha, em fração da altura dela: o que o alfinete passa da
   * borda de cima, mais a margem (#798). Zero se nada passa.
   */
  top: number;
  /** Alfinete primeiro (fica na camada da folha), depois as peças de baixo para cima. */
  layers: ExportLayer[];
};

/** Subconjunto do `CanvasRenderingContext2D` que a exportação usa (testável). */
export type ExportContext = Pick<
  CanvasRenderingContext2D,
  | 'save'
  | 'restore'
  | 'beginPath'
  | 'roundRect'
  | 'moveTo'
  | 'arcTo'
  | 'closePath'
  | 'clip'
  | 'fillRect'
  | 'translate'
  | 'rotate'
  | 'scale'
  | 'drawImage'
> & { fillStyle: CanvasRenderingContext2D['fillStyle'] };

export function exportFileName(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `gabi-archive-colagem-${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}.png`;
}

/** `roundRect` só existe a partir do Safari 16 / Firefox 112: senão, arcos. */
function roundedRect(ctx: ExportContext, w: number, h: number, r: number): void {
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(0, 0, w, h, r);
    return;
  }
  ctx.moveTo(r, 0);
  ctx.arcTo(w, 0, w, h, r);
  ctx.arcTo(w, h, 0, h, r);
  ctx.arcTo(0, h, 0, 0, r);
  ctx.arcTo(0, 0, w, 0, r);
  ctx.closePath();
}

/**
 * Tamanho do canvas: a folha (2000×3000) mais a faixa de cima (`sheetTop`, em
 * px), onde cabe o alfinete (#798).
 */
export function exportCanvasSize(plan: Pick<ExportPlan, 'top'>): {
  width: number;
  height: number;
  sheetTop: number;
} {
  // Defesa barata: NaN, Infinity ou um valor enorme não estouram o canvas (teto de 20 % da folha).
  const top = Number.isFinite(plan.top) ? Math.min(Math.max(plan.top, 0), MAX_TOP) : 0;
  const sheetTop = Math.round(top * EXPORT_HEIGHT);
  return { width: EXPORT_WIDTH, height: EXPORT_HEIGHT + sheetTop, sheetTop };
}

/**
 * Desenha o plano num contexto do `exportCanvasSize`: a folha 2000×3000 abaixo
 * da faixa do alfinete. `images` traz cada `src` já carregado com CORS
 * (`loadCorsImage`).
 */
export function drawExport(
  ctx: ExportContext,
  plan: ExportPlan,
  images: ReadonlyMap<string, CanvasImageSource>
): void {
  const W = EXPORT_WIDTH;
  const H = EXPORT_HEIGHT;
  const clipToSheet = () => {
    ctx.beginPath();
    roundedRect(ctx, W, H, plan.radius * W);
    ctx.clip();
  };
  ctx.save();
  // Daqui para baixo, (0, 0) é o canto de cima da folha.
  ctx.translate(0, exportCanvasSize(plan).sheetTop);
  ctx.save();
  clipToSheet();
  ctx.fillStyle = SHEET_COLOR;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();

  for (const layer of plan.layers) {
    const image = images.get(layer.src);
    if (!image) {
      continue;
    }
    const cx = (layer.box.x + layer.box.width / 2) * W;
    const cy = (layer.box.y + layer.box.height / 2) * H;
    ctx.save();
    // As peças ficam recortadas pela folha; o alfinete passa da borda (#798).
    if (!layer.unclipped) {
      clipToSheet();
    }
    // Mesmo transform da tela: girar e escalar em volta do centro da caixa.
    ctx.translate(cx, cy);
    ctx.rotate((layer.rotation * Math.PI) / 180);
    ctx.scale(layer.scale, layer.scale);
    ctx.drawImage(
      image,
      layer.image.x * W - cx,
      layer.image.y * H - cy,
      layer.image.width * W,
      layer.image.height * H
    );
    ctx.restore();
  }
  ctx.restore();
}

type Measured = { z: number; order: number };

function toSheet(rect: DOMRect | SheetRect, sheet: DOMRect | SheetRect): SheetRect {
  return {
    x: (rect.x - sheet.x) / sheet.width,
    y: (rect.y - sheet.y) / sheet.height,
    width: rect.width / sheet.width,
    height: rect.height / sheet.height,
  };
}

function overlapsSheet(drawn: DOMRect, sheetRect: DOMRect): boolean {
  return (
    drawn.width > 0 &&
    drawn.height > 0 &&
    drawn.right > sheetRect.left &&
    drawn.left < sheetRect.right &&
    drawn.bottom > sheetRect.top &&
    drawn.top < sheetRect.bottom
  );
}

function measurePieceLayer(
  el: HTMLElement,
  order: number,
  sheetRect: DOMRect
): (Measured & { layer: ExportLayer }) | null {
  const img = el.querySelector<HTMLImageElement>('img');
  // O `<img>` fica dentro de um `<picture>` (#192): o recorte é o `.colagens__crop`, não o pai.
  const crop = img?.closest<HTMLElement>('.colagens__crop');
  if (!img || !crop) {
    return null;
  }
  const style = getComputedStyle(el);
  // Peça oculta (no celular retrato ainda na bandeja, #105) não entra na exportação.
  if (style.visibility === 'hidden' || crop.offsetWidth <= 0 || crop.offsetHeight <= 0) {
    return null;
  }
  // Caixa sem transform: o giro/escala estão no `[data-colagens-visual]`, então
  // a medida parte da peça (que não gira) mais os offsets de layout.
  const visual = el.querySelector<HTMLElement>('[data-colagens-visual]');
  if (!overlapsSheet((visual ?? crop).getBoundingClientRect(), sheetRect)) {
    return null;
  }
  const pieceRect = el.getBoundingClientRect();
  const box = {
    x: pieceRect.x + (visual?.offsetLeft ?? 0) + crop.offsetLeft,
    y: pieceRect.y + (visual?.offsetTop ?? 0) + crop.offsetTop,
    width: crop.offsetWidth,
    height: crop.offsetHeight,
  };
  const image = {
    x: box.x + img.offsetLeft,
    y: box.y + img.offsetTop,
    width: img.offsetWidth,
    height: img.offsetHeight,
  };
  const z = Number.parseInt(style.zIndex, 10);
  return {
    z: Number.isFinite(z) ? z : 0,
    order,
    layer: {
      src: originalSrc(img),
      box: toSheet(box, sheetRect),
      image: toSheet(image, sheetRect),
      rotation: Number.parseFloat(el.dataset.rotation ?? '0') || 0,
      scale: Number.parseFloat(el.dataset.scale ?? '1') || 1,
    },
  };
}

/**
 * Lê o plano do DOM do `/colagens`: a folha (`[data-colagens-sheet]`), o
 * alfinete e cada peça (`[data-colagens-piece]`, caixa sem transform, `img`
 * recortado dentro dela, giro e escala do dataset, camada pelo `z-index` e pela
 * ordem no DOM). Proporções relativas à folha: o resultado não depende do
 * tamanho da janela.
 */
export function planFromDom(root: ParentNode): ExportPlan | null {
  const sheet = root.querySelector<HTMLElement>('[data-colagens-sheet]');
  if (!sheet) {
    return null;
  }
  const sheetRect = sheet.getBoundingClientRect();
  if (sheetRect.width <= 0 || sheetRect.height <= 0) {
    return null;
  }
  const radius = Number.parseFloat(getComputedStyle(sheet).borderTopLeftRadius) / sheetRect.width;
  const layers: ExportLayer[] = [];
  let top = 0;

  const pin = sheet.querySelector<HTMLImageElement>('.colagens__pin');
  if (pin) {
    const rect = pin.getBoundingClientRect();
    const box = toSheet(rect, sheetRect);
    layers.push({
      src: pin.currentSrc || pin.src,
      box,
      image: box,
      rotation: 0,
      scale: 1,
      unclipped: true,
    });
    // O alfinete pendurado passa da borda de cima: a área salva sobe até ele (#798).
    if (box.y < 0) {
      top = -box.y + PIN_MARGIN;
    }
  }

  const pieces: (Measured & { layer: ExportLayer })[] = [];
  root.querySelectorAll<HTMLElement>('[data-colagens-piece]').forEach((el, order) => {
    const measured = measurePieceLayer(el, order, sheetRect);
    if (measured) {
      pieces.push(measured);
    }
  });

  pieces.sort((a, b) => a.z - b.z || a.order - b.order);
  layers.push(...pieces.map((piece) => piece.layer));
  return { radius: Number.isFinite(radius) ? radius : 0, top, layers };
}

/**
 * Carrega cada imagem do plano uma vez (com CORS) e desenha num canvas novo.
 * Uma imagem que falha não derruba a exportação: a peça fica de fora.
 */
export async function renderExportPng(
  plan: ExportPlan,
  loadImage: (src: string) => Promise<CanvasImageSource>
): Promise<Blob> {
  const sources = [...new Set(plan.layers.map((layer) => layer.src))];
  const settled = await Promise.allSettled(
    sources.map(async (src) => [src, await loadImage(src)] as const)
  );
  const loaded = settled.flatMap((result) => {
    if (result.status === 'fulfilled') {
      return [result.value];
    }
    console.error('colagens: peça fora da exportação', result.reason);
    return [];
  });
  const canvas = document.createElement('canvas');
  const size = exportCanvasSize(plan);
  canvas.width = size.width;
  canvas.height = size.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('colagens: canvas 2D indisponível');
  }
  drawExport(ctx, plan, new Map(loaded));
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      // Libera o buffer de ~24 MB logo (Safari segura o canvas por mais tempo).
      canvas.width = 0;
      canvas.height = 0;
      if (blob) {
        resolve(blob);
      } else {
        reject(new Error('colagens: falha ao gerar o PNG'));
      }
    }, EXPORT_TYPE);
  });
}

/**
 * Celular (ponteiro grosso) com Web Share de arquivo: abre o menu de
 * compartilhar. Senão, download. Cancelar o compartilhamento não é erro.
 */
export async function deliverPng(blob: Blob, fileName: string): Promise<'shared' | 'downloaded'> {
  const file = new File([blob], fileName, { type: EXPORT_TYPE });
  const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  if (coarse && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return 'shared';
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return 'shared';
      }
      // Compartilhar falhou de outro jeito: cai para o download.
    }
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return 'downloaded';
}
