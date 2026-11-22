/**
 * Escala de apresentação da Home (#330): o conjunto colagem + dica + menu tem tamanho fixo em px
 * "de desenho" (`HOME_SECTION_DEFAULTS` ou o layout salvo). No desktop, o `.home-shell` é sempre
 * apresentado em escala (transform em torno do centro): a maior escala ≤ 1 que cabe na janela,
 * vezes `HOME_FIT_FACTOR` (#375). No celular vale a mesma escala (#312): a composição encolhe até
 * caber inteira na tela, com o menu e a dica dentro dela.
 * O layout salvo não muda: a escala é só de apresentação.
 */

/**
 * Fração da escala que cabe na janela usada na apresentação (#375): o dono escolheu ver a
 * composição do Figma a 85% do tamanho que caberia, em qualquer tela, centrada.
 */
export const HOME_FIT_FACTOR = 0.85;

/** Quadro do Figma da Home, em px de desenho (#352): as seções somam pelo menos este tamanho. */
export const HOME_FRAME = { width: 1920, height: 1080 } as const;

/**
 * `sizes` de uma imagem da Home com `width` px de desenho (#546; a mesma conta do retrato, #390):
 * a largura na tela com a escala de apresentação. A caixa que a escala mede é pelo menos o
 * `HOME_FRAME`, então a peça nunca passa de `width × HOME_FIT_FACTOR × min(1, janela / quadro)`,
 * e a conta, arredondada para cima, nunca subestima a peça. Sem isso, o `sizes` em px de desenho
 * faria o celular, onde a Home encolhe, baixar a variante de 2x.
 *
 * Premissa, a mesma da #390: as alturas padrão das seções (`HOME_SECTION_DEFAULTS`) e a escala
 * própria da peça ≤ 1. Alturas e escalas editadas no debug (layout salvo) podem fazer a conta
 * subestimar a peça, e a imagem sai um pouco mais macia até o 2x.
 *
 * O `home-image-sizes.test.ts` (#481) confere, para cada componente que chama esta função, que o
 * `width` passado é a largura da peça no SCSS e que o `sizes` cobre a peça com a escala padrão dela.
 */
export function homeImageSizes(width: number): string {
  const max = width * HOME_FIT_FACTOR;
  const up = (value: number) => Math.ceil(value * 10 - 1e-9) / 10;
  const vw = up((max / HOME_FRAME.width) * 100);
  const vh = up((max / HOME_FRAME.height) * 100);
  return `min(${Math.ceil(max)}px, ${vw}vw, ${vh}vh)`;
}

/** Escala de apresentação a partir da escala que cabe (`computeHomeFitScale`), em milésimos. */
export function presentHomeScale(fit: number): number {
  return Math.floor(fit * HOME_FIT_FACTOR * 1000 + 1e-9) / 1000;
}

/** Variável CSS com a escala aplicada, lida pelo drag das seções e da colagem. */
export const HOME_SCALE_VAR = '--home-scale';

export type HomeFitBox = { top: number; bottom: number; left: number; right: number };

/**
 * Maior escala ≤ 1 que põe `content` (coordenadas do shell sem escala) dentro de
 * `[0, width] × [0, height]` quando a escala é aplicada em torno do centro do shell.
 */
export function computeHomeFitScale(content: HomeFitBox, width: number, height: number): number {
  if (!(width > 0 && height > 0)) {
    return 1;
  }
  const cx = width / 2;
  const cy = height / 2;
  let scale = 1;
  const limit = (half: number, overflow: number) => {
    if (overflow > half) {
      scale = Math.min(scale, half / overflow);
    }
  };
  limit(cy, cy - content.top);
  limit(cy, content.bottom - cy);
  limit(cx, cx - content.left);
  limit(cx, content.right - cx);
  return Math.max(0.1, Math.floor(scale * 1000) / 1000);
}

/**
 * Escala aplicada na Home: a que cabe vezes o fator (`presentHomeScale`), limitada pela escala que
 * põe a caixa girada das peças (`turned`) dentro da janela inteira, sem o fator (#447). O giro não
 * entra na conta do fator, para não mudar a escala 0,85 aprovada na #375 (o retrato do quadro do
 * Figma passa uns 7 px da borda, dentro da folga); mas uma peça grande levada à borda e girada no
 * modo de edição passaria da janela, e o limite a traz de volta. Sem peças, `turned` fica vazia
 * (±Infinity), cabe com escala 1 e não limita nada.
 */
export function homeScaleFor(
  content: HomeFitBox,
  turned: HomeFitBox,
  width: number,
  height: number
): number {
  return Math.min(
    presentHomeScale(computeHomeFitScale(content, width, height)),
    computeHomeFitScale(turned, width, height)
  );
}

/** Escala atual da Home para um elemento dentro dela (1 fora da Home ou sem escala). */
export function homeScaleOf(el: Element): number {
  const shell = el.closest<HTMLElement>('[data-home-sections]');
  const value = Number.parseFloat(shell?.style.getPropertyValue(HOME_SCALE_VAR) ?? '');
  return Number.isFinite(value) && value > 0 ? value : 1;
}

function sectionY(el: HTMLElement): number {
  const y = Number.parseFloat(el.style.getPropertyValue('--home-section-y'));
  return Number.isFinite(y) ? y : 0;
}

/** Caixa vazia: qualquer `extend` a substitui, e ela cabe com escala 1. */
function emptyBox(): HomeFitBox {
  return { top: Infinity, bottom: -Infinity, left: Infinity, right: -Infinity };
}

function extend(box: HomeFitBox, top: number, bottom: number, left: number, right: number): void {
  box.top = Math.min(box.top, top);
  box.bottom = Math.max(box.bottom, bottom);
  box.left = Math.min(box.left, left);
  box.right = Math.max(box.right, right);
}

/** Escala própria e origem do transform da peça, no `.collage-editable__visual` (`applyVisual`). */
function pieceGrowth(visual: HTMLElement): { grow: number; ox: number; oy: number } | null {
  const style = getComputedStyle(visual);
  // `rotate(...) scale(...)` vira `matrix(a, b, ...)`: o comprimento de (a, b) é a escala.
  const match = /^matrix\(([^,]+),([^,]+),/.exec(style.transform);
  const grow = match ? Math.hypot(Number(match[1]), Number(match[2])) : 1;
  const [ox, oy] = style.transformOrigin.split(' ').map(Number.parseFloat);
  return grow > 0 && Number.isFinite(grow + ox + oy) ? { grow, ox, oy } : null;
}

/**
 * Caixas do conteúdo da Home, em coordenadas do shell sem a escala; `null` sem seções.
 *
 * `content`: as seções (offset* ignoram transform) e as peças da colagem (#332). O stage tem
 * `overflow: visible`, então uma peça arrastada para fora dele ainda aparece e também precisa
 * caber na janela. A caixa de tela da peça volta às coordenadas do shell sem escala
 * (`(tela - borda do shell) / escala`) e cresce pela escala própria da peça em torno da origem do
 * transform dela (o chaveiro pende do topo). A rotação fica de fora de propósito: no quadro do
 * Figma o retrato girado passa uns px da borda, e contá-la mudaria a escala aprovada na #375.
 *
 * `turned`: as peças com o giro (#447), a caixa de tela do `.collage-editable__visual`, que já
 * conta o `rotate(...) scale(...)` dele; entra na escala sem o fator (`homeScaleFor`).
 *
 * O script inline de `Home.astro` repete esta conta para a primeira pintura (#332, #447): mudou
 * aqui, mude lá (o E2E `home-fit.spec.ts` confere que os dois dão a mesma escala).
 */
function measureContent(shell: HTMLElement): [content: HomeFitBox, turned: HomeFitBox] | null {
  const sections = shell.querySelectorAll<HTMLElement>(':scope > [data-home-section]');
  if (sections.length === 0) {
    return null;
  }
  const content = emptyBox();
  const turned = emptyBox();
  for (const el of sections) {
    const top = el.offsetTop + sectionY(el);
    extend(content, top, top + el.offsetHeight, el.offsetLeft, el.offsetLeft + el.offsetWidth);
  }
  const origin = shell.getBoundingClientRect();
  const scale = origin.width / shell.offsetWidth;
  // Sem layout (offsetWidth 0) a razão é NaN ou Infinity, e as peças ficam de fora.
  const pieces =
    scale > 0 && scale < Infinity
      ? shell.querySelectorAll<HTMLElement>('[data-collage-editor-item]')
      : [];
  for (const piece of pieces) {
    const r = piece.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) {
      continue;
    }
    // Em coordenadas do shell sem escala; a origem do transform já é em px de layout.
    const left = (r.left - origin.left) / scale;
    const top = (r.top - origin.top) / scale;
    const visual = piece.querySelector<HTMLElement>('.collage-editable__visual');
    const g = (visual && pieceGrowth(visual)) || { grow: 1, ox: 0, oy: 0 };
    extend(
      content,
      top + g.oy * (1 - g.grow),
      top + g.oy + (r.height / scale - g.oy) * g.grow,
      left + g.ox * (1 - g.grow),
      left + g.ox + (r.width / scale - g.ox) * g.grow
    );
    const v = visual?.getBoundingClientRect();
    if (v && (v.width || v.height)) {
      extend(
        turned,
        (v.top - origin.top) / scale,
        (v.bottom - origin.top) / scale,
        (v.left - origin.left) / scale,
        (v.right - origin.left) / scale
      );
    }
  }
  return [content, turned];
}

export function fitHome(shell: HTMLElement): number {
  const boxes = measureContent(shell);
  const scale = boxes ? homeScaleFor(...boxes, shell.clientWidth, shell.clientHeight) : 1;
  if (scale < 1) {
    shell.style.setProperty(HOME_SCALE_VAR, String(scale));
    shell.style.transform = `scale(${scale})`;
  } else {
    shell.style.removeProperty(HOME_SCALE_VAR);
    shell.style.removeProperty('transform');
  }
  shell.dataset.homeScale = String(scale);
  return scale;
}

/** Evento que as seções disparam quando o layout delas muda (fim de drag, resize, HUD). */
export const HOME_SECTIONS_CHANGE_EVENT = 'home-sections:change';

/**
 * Fim de um gesto numa peça da colagem (arrastar, girar, redimensionar, campo do inspetor): a
 * escala reajusta só no fim, como nas seções, para a peça não fugir do ponteiro no meio (#332).
 * No `document`, porque o ponteiro pode soltar fora do shell.
 */
const PIECE_GESTURE_END_EVENTS = ['pointerup', 'pointercancel', 'change'] as const;

/** Liga o ajuste à janela; devolve o teardown. */
export function initHomeFit(shell: HTMLElement): () => void {
  let frame = 0;
  const schedule = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => fitHome(shell));
  };
  fitHome(shell);
  const observer = new ResizeObserver(schedule);
  observer.observe(shell);
  shell.addEventListener(HOME_SECTIONS_CHANGE_EVENT, schedule);
  for (const type of PIECE_GESTURE_END_EVENTS) {
    document.addEventListener(type, schedule, true);
  }
  return () => {
    cancelAnimationFrame(frame);
    observer.disconnect();
    shell.removeEventListener(HOME_SECTIONS_CHANGE_EVENT, schedule);
    for (const type of PIECE_GESTURE_END_EVENTS) {
      document.removeEventListener(type, schedule, true);
    }
    shell.style.removeProperty(HOME_SCALE_VAR);
    shell.style.removeProperty('transform');
    delete shell.dataset.homeScale;
  };
}

/**
 * Na chegada à Home por View Transition (#332): o `astro:after-swap` roda dentro do callback da
 * transição, antes da captura do estado novo, e o init da Home (`astro:page-load`) só depois dela.
 * Ajustar aqui faz a transição já mostrar a Home na escala certa, sem salto no fim. Registrado uma
 * vez pelo script do layout, que persiste entre as rotas (o módulo da Home só carrega depois do
 * swap na primeira visita).
 */
export function fitHomeAfterSwap(): void {
  const shell = document.querySelector<HTMLElement>('[data-home-sections]');
  if (shell) {
    fitHome(shell);
  }
}
