/**
 * Escala de apresentação da Home (#330): o conjunto colagem + dica + menu tem tamanho fixo em px
 * "de desenho" (`HOME_SECTION_DEFAULTS` ou o layout salvo). No desktop, o `.home-shell` é sempre
 * apresentado em escala (transform em torno do centro): a maior escala ≤ 1 que cabe na janela, vezes
 * `HOME_MENU_FIT` (#705: o dono quer o menu com folga, como de #375 a #769; a #769 tinha tirado o
 * fator). A composição interna é a do Figma (#769). No celular vale a mesma escala (#312): a
 * composição encolhe até caber inteira na tela, com o menu e a dica dentro dela.
 * O layout salvo não muda: a escala é só de apresentação.
 *
 * Esta escala é a do estado "menu" da Home (#705); a abertura põe `scale` e `translate` por cima
 * dela, com as variáveis que `fitHome` escreve (`home-state.ts`).
 */

import {
  applyHomeOpening,
  ensureHomeState,
  HOME_OPENING_FILL,
  HOME_OPENING_VARS,
  homeOpeningFor,
} from './home-state';

/**
 * Quanto a caixa girada das peças (`turned`) pode passar da janela, em px de desenho, sem encolher a
 * Home (#769): no quadro do Figma, o retrato girado 5,25° passa 7,05 px do topo, e o quadro o
 * corta. Quem passa disso (uma peça girada ou levada à borda no modo de edição, #447) cabe inteira.
 */
export const HOME_TURNED_SLACK = 8;

/**
 * Fração da escala que cabe aplicada no estado "menu" (#705, decisão do dono de 08/12/2026): o
 * shell inteiro (colagem, dica e menu) cabe na tela com folga, como o `HOME_FIT_FACTOR` da #375
 * fazia antes da #769. O script inline de `Home.astro` usa o mesmo valor.
 */
export const HOME_MENU_FIT = 0.85;

/** Quadro do Figma da Home, em px de desenho (#352): as seções somam pelo menos este tamanho. */
export const HOME_FRAME = { width: 1920, height: 1080 } as const;

/**
 * A colagem padrão (a seção `stage` de `HOME_SECTION_DEFAULTS`, conferida pelo
 * `home-image-sizes.test.ts`), que a abertura põe a `HOME_OPENING_FILL` da tela (#705).
 */
export const HOME_STAGE = { width: 1920, height: 866 } as const;

/**
 * Media query e palco retrato da Home no celular (`<= $bp-tablet` em retrato, #894 opção C):
 * mantém o shell em escala 1 (dica e menu legíveis e tocáveis) e escala apenas a colagem retrato
 * (`1080 × 1160`), sem alterar o quadro horizontal de `1920 × 1080` do desktop.
 */
export const HOME_PORTRAIT_MEDIA = '(max-width: 768px) and (orientation: portrait)';
export const HOME_PORTRAIT_STAGE = { width: 1080, height: 1160 } as const;
export const HOME_PORTRAIT_SCALE_VAR = '--home-portrait-scale';

/**
 * `sizes` de uma imagem da Home com `width` px de desenho (#546; a mesma conta do retrato, #390):
 * a largura na tela no maior dos dois estados (#705). A abertura é sempre o maior: a colagem padrão
 * (`HOME_STAGE`) a `HOME_OPENING_FILL` da tela, `width × min(0,92 × janela / colagem)`, contra
 * `width × HOME_MENU_FIT × min(1, janela / quadro)` no menu. Sem teto em px: em telas maiores que o
 * quadro a abertura amplia a colagem. A conta, arredondada para cima, nunca subestima a peça. Sem
 * isso, o `sizes` em px de desenho faria o celular, onde a Home encolhe, baixar a variante de 2x.
 *
 * Premissa, a mesma da #390: as alturas padrão das seções (`HOME_SECTION_DEFAULTS`) e a escala
 * própria da peça ≤ 1. Alturas e escalas editadas no debug (layout salvo) podem fazer a conta
 * subestimar a peça, e a imagem sai um pouco mais macia até o 2x.
 *
 * O `home-image-sizes.test.ts` (#481) confere, para cada componente que chama esta função, que o
 * `width` passado é a largura da peça no SCSS e que o `sizes` cobre a peça com a escala padrão dela.
 */
export function homeImageSizes(width: number): string {
  const max = width * HOME_OPENING_FILL;
  const up = (value: number) => Math.ceil(value * 10 - 1e-9) / 10;
  const vw = up((max / HOME_STAGE.width) * 100);
  const vh = up((max / HOME_STAGE.height) * 100);
  return `min(${vw}vw, ${vh}vh)`;
}

/**
 * Variável CSS com a escala aplicada, lida pelo drag das seções e da colagem. Sempre escrita depois
 * do ajuste (#769: quem lê a variável sabe que o ajuste já rodou); o `transform` só entra abaixo de
 * 1, o que com `HOME_MENU_FIT` é sempre.
 */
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
 * Escala aplicada na Home (estado "menu"): a que cabe (`content`) vezes `HOME_MENU_FIT` (#705).
 * A caixa girada das peças (`turned`, #447) pode passar da janela até `HOME_TURNED_SLACK` px de desenho, como o retrato do
 * quadro do Figma; se passa disso (uma peça grande levada à borda e girada no modo de edição), a
 * escala a põe inteira na janela. Sem peças, `turned` fica vazia (±Infinity), cabe com escala 1 e
 * não limita nada.
 *
 * O script inline de `Home.astro` repete esta conta para a primeira pintura: mudou aqui, mude lá.
 */
export function homeScaleFor(
  content: HomeFitBox,
  turned: HomeFitBox,
  width: number,
  height: number
): number {
  const scale = computeHomeFitScale(content, width, height);
  const slack = HOME_TURNED_SLACK;
  const loose = {
    top: turned.top + slack,
    bottom: turned.bottom - slack,
    left: turned.left + slack,
    right: turned.right - slack,
  };
  const fit =
    computeHomeFitScale(loose, width, height) >= scale
      ? scale
      : Math.min(scale, computeHomeFitScale(turned, width, height));
  // O menu com folga (#705): a escala que cabe vezes `HOME_MENU_FIT`.
  return Math.floor(fit * HOME_MENU_FIT * 1000 + 1e-9) / 1000;
}

/** Escala atual da Home para um elemento dentro dela (1 fora da Home ou sem escala). */
export function homeScaleOf(el: Element): number {
  const shell = el.closest<HTMLElement>('[data-home-sections]');
  const portrait = Number.parseFloat(shell?.style.getPropertyValue(HOME_PORTRAIT_SCALE_VAR) ?? '');
  if (Number.isFinite(portrait) && portrait > 0) {
    return portrait;
  }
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
 * Figma o retrato girado passa uns px da borda, e contá-la encolheria o quadro do Figma (#769).
 *
 * `turned`: as peças com o giro (#447), a caixa de tela do `.collage-editable__visual`, que já
 * conta o `rotate(...) scale(...)` dele; entra na escala com a folga `HOME_TURNED_SLACK` (`homeScaleFor`).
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
  const isPortraitMobile =
    typeof window !== 'undefined' && window.matchMedia(HOME_PORTRAIT_MEDIA).matches;
  const stage = shell.querySelector<HTMLElement>(':scope > [data-home-section="stage"]');

  if (isPortraitMobile) {
    shell.style.setProperty(HOME_SCALE_VAR, '1');
    shell.style.removeProperty('transform');
    shell.dataset.homeScale = '1';
    if (stage && stage.clientWidth > 0 && stage.clientHeight > 0) {
      const portraitScale =
        Math.round(
          Math.min(
            stage.clientWidth / HOME_PORTRAIT_STAGE.width,
            stage.clientHeight / HOME_PORTRAIT_STAGE.height
          ) * 1e4
        ) / 1e4;
      shell.style.setProperty(HOME_PORTRAIT_SCALE_VAR, String(portraitScale));
      const box = {
        left: stage.offsetLeft,
        top: stage.offsetTop + sectionY(stage),
        width: stage.offsetWidth,
        height: stage.offsetHeight,
      };
      applyHomeOpening(
        shell,
        homeOpeningFor(box, 1, shell.clientWidth, shell.clientHeight, box.top + box.height / 2)
      );
    }
    return 1;
  }

  shell.style.removeProperty(HOME_PORTRAIT_SCALE_VAR);
  const boxes = measureContent(shell);
  const scale = boxes ? homeScaleFor(...boxes, shell.clientWidth, shell.clientHeight) : 1;
  shell.style.setProperty(HOME_SCALE_VAR, String(scale));
  if (scale < 1) {
    shell.style.transform = `scale(${scale})`;
  } else {
    shell.style.removeProperty('transform');
  }
  shell.dataset.homeScale = String(scale);
  // Abertura (#705): a colagem a partir deste layout, na fração da tela (`homeOpeningFor`).
  if (stage) {
    const box = {
      left: stage.offsetLeft,
      top: stage.offsetTop + sectionY(stage),
      width: stage.offsetWidth,
      height: stage.offsetHeight,
    };
    applyHomeOpening(shell, homeOpeningFor(box, scale, shell.clientWidth, shell.clientHeight));
  }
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
    shell.style.removeProperty(HOME_PORTRAIT_SCALE_VAR);
    shell.style.removeProperty('transform');
    for (const name of Object.values(HOME_OPENING_VARS)) {
      shell.style.removeProperty(name);
    }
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
    // A Home chega pela abertura (#705), também por View Transition.
    ensureHomeState(shell);
  }
}
