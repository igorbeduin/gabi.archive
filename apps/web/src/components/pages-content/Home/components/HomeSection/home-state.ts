/**
 * Home em dois estados (#705, decisões do dono de 08/12/2026):
 *
 * - **Abertura** (`opening`, o estado ao carregar): só a colagem aparece, centrada e ocupando
 *   `HOME_OPENING_FILL` da tela no eixo que limitar primeiro. A dica e o menu ficam escondidos,
 *   sem foco nem clique (`inert`).
 * - **Menu** (`menu`): a composição da Home (#769) na escala que cabe vezes `HOME_MENU_FIT`
 *   (0,85, home-fit.ts), com a dica e o menu.
 *
 * Um gesto de "rolar" troca o estado; a página continua sem rolagem real. Para baixo (roda,
 * swipe, ↓, PageDown, espaço) vai ao menu; para cima (roda, swipe, ↑, PageUp) volta à abertura.
 * Tab na abertura vai ao menu e leva o foco ao primeiro item dele: quem navega pelo teclado sempre
 * alcança o menu. Um gesto por transição: os outros são ignorados até ela acabar. Quem usa leitor
 * de tela (que consome os gestos e as setas) tem o botão oculto `HOME_SHOW_MENU`, fora do trecho
 * `inert`, que faz o mesmo que o Tab.
 *
 * A abertura é só apresentação: `scale` e `translate` no `.home-shell`, por cima da escala de
 * `fitHome`, com as variáveis que `fitHome` escreve (`homeOpeningFor`). O script inline de
 * `Home.astro` põe a abertura antes da primeira pintura e repete a conta: mudou aqui, mude lá.
 */

export type HomeState = 'opening' | 'menu';

/** Fração da tela que a colagem (a seção `stage`) ocupa na abertura, no eixo que limitar. */
export const HOME_OPENING_FILL = 0.92;

/** Duração da troca de estado. A mesma de `$home-state-duration` (`_variables.scss`). */
export const HOME_STATE_DURATION_MS = 700;

/**
 * Atraso da entrada da dica e do menu, em fração da transição. O mesmo de
 * `$home-state-reveal-delay` (`_variables.scss`).
 */
export const HOME_STATE_REVEAL_DELAY = 0.35;

/** |deltaY| mínimo de um evento de roda para contar como gesto (ruído de trackpad fica de fora). */
export const HOME_WHEEL_THRESHOLD = 4;

/** Deslocamento vertical mínimo do dedo, em px, para um swipe contar como gesto. */
export const HOME_SWIPE_THRESHOLD = 40;

/**
 * Teto, depois do `load`, para o script inline mostrar o menu se o módulo não marcou o shell
 * (`HOME_STATE_READY`): sem o módulo, nenhum gesto chegaria ao menu.
 */
export const HOME_STATE_FALLBACK_MS = 4000;

/** Marca do shell posta por `initHomeState`: os gestos do módulo estão ligados. */
export const HOME_STATE_READY = 'data-home-state-ready';

/** O botão oculto da abertura (fora do trecho `inert`), para leitor de tela. */
export const HOME_SHOW_MENU = '[data-home-show-menu]';

/** Variáveis CSS da abertura no `.home-shell`, escritas por `fitHome` e pelo script inline. */
export const HOME_OPENING_VARS = {
  scale: '--home-opening-scale',
  x: '--home-opening-x',
  y: '--home-opening-y',
} as const;

/** As peças da colagem: um toque que começa nelas é arrasto, não swipe. */
const COLLAGE_PIECES = '[data-collage-editor-item], .collage-editable--interactive';

const DOWN_KEYS = new Set(['ArrowDown', 'PageDown', ' ']);
const UP_KEYS = new Set(['ArrowUp', 'PageUp']);

/** A dica e o menu: o que a abertura esconde. O script inline de `Home.astro` usa o mesmo. */
export const REVEALED_SECTIONS =
  ':scope > [data-home-section="hint"], :scope > [data-home-section="nav"]';

export type HomeOpening = { scale: number; x: number; y: number };

export type HomeStageBox = { left: number; top: number; width: number; height: number };

/**
 * Faixa vertical que as peças do layout padrão (`HOME_COLLAGE_DEFAULT_ITEMS`) ocupam, em px de
 * desenho a partir do topo da seção `stage` (#844): a caixa girada do retrato, 945 × 945 em
 * (497, −7) da camada `gif_foto` do Figma (#375), que contém todas as outras peças. O centro dela
 * (465,5) fica abaixo do meio da seção (433): as peças passam da borda de baixo da colagem.
 *
 * É uma constante, e não a medida das peças, porque o script inline de `Home.astro` põe a abertura
 * antes da primeira pintura, quando o layout das peças (aplicado pelo módulo) ainda não existe; os
 * dois precisam dar o mesmo valor (`home-fit.spec.ts`). O `home-vertical-center.spec.ts` mede as
 * peças e falha se a faixa deixar de ser a delas.
 */
export const HOME_OPENING_BAND = { top: -7, bottom: 938 } as const;

/**
 * Escala e deslocamento da abertura, por cima da escala `fit` do layout de sempre (`fitHome`).
 * `stage` é a caixa da colagem em coordenadas do shell sem escala; `width` × `height`, o shell (a
 * tela da Home). O `translate` é aplicado antes do `scale` e do `transform` (em torno do centro do
 * shell), então desloca em px de tela.
 *
 * A escala e o centro horizontal vêm da seção `stage`; o centro vertical, da faixa das peças
 * (`HOME_OPENING_BAND`, #844). Centrar a seção deixava um vazio em cima.
 */
export function homeOpeningFor(
  stage: HomeStageBox,
  fit: number,
  width: number,
  height: number,
  verticalCenter?: number
): HomeOpening {
  if (!(stage.width > 0 && stage.height > 0 && width > 0 && height > 0 && fit > 0)) {
    return { scale: 1, x: 0, y: 0 };
  }
  const fill = HOME_OPENING_FILL;
  const k = Math.min((fill * width) / (fit * stage.width), (fill * height) / (fit * stage.height));
  const centerY =
    verticalCenter ?? stage.top + (HOME_OPENING_BAND.top + HOME_OPENING_BAND.bottom) / 2;
  return {
    scale: Math.round(k * 1e4) / 1e4,
    x: Math.round(-k * fit * (stage.left + stage.width / 2 - width / 2) * 100) / 100,
    y: Math.round(-k * fit * (centerY - height / 2) * 100) / 100,
  };
}

export function applyHomeOpening(shell: HTMLElement, opening: HomeOpening): void {
  shell.style.setProperty(HOME_OPENING_VARS.scale, String(opening.scale));
  shell.style.setProperty(HOME_OPENING_VARS.x, `${opening.x}px`);
  shell.style.setProperty(HOME_OPENING_VARS.y, `${opening.y}px`);
}

export function homeStateOf(shell: HTMLElement): HomeState {
  return shell.dataset.homeState === 'menu' ? 'menu' : 'opening';
}

function showMenuControl(shell: HTMLElement): HTMLElement | null {
  return shell.parentElement?.querySelector<HTMLElement>(HOME_SHOW_MENU) ?? null;
}

/**
 * Põe o estado; na abertura, a dica e o menu saem do foco, do clique e da leitura (`inert`). Se o
 * foco estava neles, vai antes ao botão oculto: o `inert` o derrubaria no `body`.
 */
export function setHomeState(shell: HTMLElement, state: HomeState): void {
  const sections = [...shell.querySelectorAll<HTMLElement>(REVEALED_SECTIONS)];
  const active = document.activeElement;
  if (state === 'opening' && sections.some((el) => el.contains(active))) {
    showMenuControl(shell)?.focus({ preventScroll: true });
  }
  shell.dataset.homeState = state;
  for (const el of sections) {
    el.inert = state === 'opening';
  }
}

/** Sem estado (chegada por View Transition, antes do script inline): começa na abertura. */
export function ensureHomeState(shell: HTMLElement): void {
  setHomeState(shell, homeStateOf(shell));
}

/** Menu na hora, sem animação (o modo debug edita a dica e o menu, que a abertura esconde). */
export function showHomeMenu(shell: HTMLElement): void {
  delete shell.dataset.homeSwitching;
  setHomeState(shell, 'menu');
}

function reducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

const TEXT_FIELDS =
  'input, textarea, select, [contenteditable=""], [contenteditable="true"], ' +
  '[contenteditable="plaintext-only"]';

/** Tecla num campo de texto não é gesto (nem o Tab); espaço num botão é o clique dele. */
function keyBelongsToTarget(event: KeyboardEvent): boolean {
  const target = event.target instanceof Element ? event.target : null;
  if (!target) {
    return false;
  }
  if (target.closest(TEXT_FIELDS)) {
    return true;
  }
  return event.key === ' ' && target.closest('button, [role="button"], summary') !== null;
}

/**
 * O que uma tecla pede: `'tab'` (na abertura, vai ao menu com o foco nele), um estado (↓, PageDown,
 * espaço; ↑, PageUp) ou nada (com modificador, ou tecla que é do alvo).
 */
function keyGesture(event: KeyboardEvent): HomeState | 'tab' | null {
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) {
    return null;
  }
  if (keyBelongsToTarget(event)) {
    return null;
  }
  if (event.key === 'Tab') {
    return 'tab';
  }
  if (DOWN_KEYS.has(event.key)) {
    return 'menu';
  }
  return UP_KEYS.has(event.key) ? 'opening' : null;
}

/** Liga os gestos que trocam o estado; devolve o teardown. */
export function initHomeState(shell: HTMLElement): () => void {
  ensureHomeState(shell);
  const home = shell.closest<HTMLElement>('#home-container');
  const ac = new AbortController();
  const { signal } = ac;
  let busyUntil = 0;
  let timer = 0;
  /** Conta as trocas: o fim de uma troca antiga não tira o atributo de uma nova. */
  let switches = 0;
  let touchY: number | null = null;

  /** Troca o estado; `force` ignora a trava da transição (Tab). Devolve se trocou. */
  const go = (state: HomeState, force = false): boolean => {
    if (home?.dataset.debugActive === 'true' || homeStateOf(shell) === state) {
      return false;
    }
    const now = performance.now();
    if (!force && now < busyUntil) {
      return false;
    }
    window.clearTimeout(timer);
    if (reducedMotion()) {
      // Movimento reduzido: a troca é instantânea, sem transição e sem trava.
      switches += 1;
      delete shell.dataset.homeSwitching;
      setHomeState(shell, state);
      busyUntil = 0;
      return true;
    }
    // A dica e o menu entram depois do atraso: a trava cobre a entrada inteira.
    const ms = HOME_STATE_DURATION_MS * (state === 'menu' ? 1 + HOME_STATE_REVEAL_DELAY : 1);
    busyUntil = now + ms;
    shell.dataset.homeSwitching = '';
    setHomeState(shell, state);
    const switchId = ++switches;
    timer = window.setTimeout(() => {
      // A transição começa no quadro seguinte ao gesto: com a página carregada ela pode passar um
      // pouco do relógio. Tirar o atributo antes a cortaria; espera as que ainda rodam.
      const running = [shell, ...shell.querySelectorAll(REVEALED_SECTIONS)].flatMap((el) =>
        el.getAnimations().filter((a) => a instanceof CSSTransition)
      );
      Promise.allSettled(running.map((a) => a.finished)).then(() => {
        if (switchId === switches) {
          delete shell.dataset.homeSwitching;
        }
      });
    }, ms);
    return true;
  };

  const onWheel = (event: WheelEvent) => {
    // Ctrl + roda é o zoom (pinça do trackpad), não rolagem.
    if (event.ctrlKey || Math.abs(event.deltaY) <= HOME_WHEEL_THRESHOLD) {
      return;
    }
    go(event.deltaY > 0 ? 'menu' : 'opening');
  };

  const onTouchStart = (event: TouchEvent) => {
    // Arrastar uma peça da colagem não é swipe.
    const onPiece =
      event.target instanceof Element && event.target.closest(COLLAGE_PIECES) !== null;
    touchY = event.touches.length === 1 && !onPiece ? event.touches[0].clientY : null;
  };

  const onTouchMove = (event: TouchEvent) => {
    if (touchY === null || event.touches.length !== 1) {
      return;
    }
    const dy = touchY - event.touches[0].clientY;
    if (Math.abs(dy) > HOME_SWIPE_THRESHOLD) {
      touchY = null;
      go(dy > 0 ? 'menu' : 'opening');
    }
  };

  const onTouchEnd = () => {
    touchY = null;
  };

  /** Vai ao menu e leva o foco a um item dele (o último com `last`). Devolve se trocou. */
  const openMenuFocused = (last: boolean): boolean => {
    if (homeStateOf(shell) !== 'opening' || !go('menu', true)) {
      return false;
    }
    const links = shell.querySelectorAll<HTMLElement>('[data-home-section="nav"] a[href]');
    // Sem rolar: a página é travada, e o foco não pode deslocar o shell (#705).
    links[last ? links.length - 1 : 0]?.focus({ preventScroll: true });
    return true;
  };

  const onKeyDown = (event: KeyboardEvent) => {
    const gesture = keyGesture(event);
    if (gesture === 'tab') {
      if (openMenuFocused(event.shiftKey)) {
        event.preventDefault();
      }
    } else if (gesture) {
      go(gesture);
    }
  };

  // O botão oculto (leitor de tela): mesmo efeito do Tab. No menu, não faz nada.
  showMenuControl(shell)?.addEventListener('click', () => openMenuFocused(false), { signal });

  // Passivos (salvo o teclado, que segura o Tab): os efeitos de roda da colagem (chaveiro, tilt,
  // mosaico) continuam recebendo os mesmos eventos.
  window.addEventListener('wheel', onWheel, { passive: true, signal });
  window.addEventListener('touchstart', onTouchStart, { passive: true, signal });
  window.addEventListener('touchmove', onTouchMove, { passive: true, signal });
  window.addEventListener('touchend', onTouchEnd, { passive: true, signal });
  window.addEventListener('touchcancel', onTouchEnd, { passive: true, signal });
  window.addEventListener('keydown', onKeyDown, { signal });
  shell.setAttribute(HOME_STATE_READY, '');

  return () => {
    ac.abort();
    shell.removeAttribute(HOME_STATE_READY);
    window.clearTimeout(timer);
    delete shell.dataset.homeSwitching;
  };
}
