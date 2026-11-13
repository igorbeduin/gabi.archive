/**
 * Escala de apresentação da Home (#330): o conjunto colagem + dica + menu tem tamanho fixo em px
 * "de desenho" (`HOME_SECTION_DEFAULTS` ou o layout salvo). No desktop, o `.home-shell` é sempre
 * apresentado em escala (transform em torno do centro): a maior escala ≤ 1 que cabe na janela,
 * vezes `HOME_FIT_FACTOR` (#375). No celular (até 768 px) não há escala.
 * O layout salvo não muda: a escala é só de apresentação.
 */

/** Abaixo disto (`$bp-tablet`) a composição do celular é outra decisão (#312): sem escala. */
export const HOME_FIT_MIN_VIEWPORT_PX = 768;

/**
 * Fração da escala que cabe na janela usada na apresentação (#375): o dono escolheu ver a
 * composição do Figma a 85% do tamanho que caberia, em qualquer tela, centrada.
 */
export const HOME_FIT_FACTOR = 0.85;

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

/** Caixa das seções em coordenadas do shell, sem a escala (offset* ignoram transform). */
function measureContent(shell: HTMLElement): HomeFitBox | null {
  const sections = [...shell.querySelectorAll<HTMLElement>(':scope > [data-home-section]')];
  if (sections.length === 0) {
    return null;
  }
  const box = { top: Infinity, bottom: -Infinity, left: Infinity, right: -Infinity };
  for (const el of sections) {
    const top = el.offsetTop + sectionY(el);
    box.top = Math.min(box.top, top);
    box.bottom = Math.max(box.bottom, top + el.offsetHeight);
    box.left = Math.min(box.left, el.offsetLeft);
    box.right = Math.max(box.right, el.offsetLeft + el.offsetWidth);
  }
  return box;
}

export function fitHome(shell: HTMLElement): number {
  const content = measureContent(shell);
  const scale =
    content && window.innerWidth > HOME_FIT_MIN_VIEWPORT_PX
      ? presentHomeScale(computeHomeFitScale(content, shell.clientWidth, shell.clientHeight))
      : 1;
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
  return () => {
    cancelAnimationFrame(frame);
    observer.disconnect();
    shell.removeEventListener(HOME_SECTIONS_CHANGE_EVENT, schedule);
    shell.style.removeProperty(HOME_SCALE_VAR);
    shell.style.removeProperty('transform');
    delete shell.dataset.homeScale;
  };
}
