import {
  completedSteps,
  currentTarget,
  GUIDE_TASKS,
  type GuideRun,
  type GuideSnapshot,
  type GuideTarget,
  type GuideTaskId,
  guideSuggestions,
  guideTask,
  isGuideTaskId,
  reopenOffer,
  startGuide,
  trackPiece,
} from './archive-guide';

/**
 * Botão "Guias" e cartão de passos no menu lateral (#380). O cartão ocupa o lugar dos links do
 * menu; com o modal da peça aberto, ele sobe para a camada de cima (popover) para continuar
 * visível sobre o fundo escurecido. Lá ele fica inerte (o modal prende o foco): os botões dele
 * só valem com o modal fechado, e o texto do passo diz isso quando precisa. O cartão só sobe se
 * couber inteiro na altura da tela, se o retângulo dele não cruzar o do `<dialog>` (regra por
 * geometria, sem breakpoint) e se o navegador tiver a Popover API; senão, o passo aparece na faixa
 * visível do alto do modal, grudada no topo da área que rola. Em tela estreita, o cartão fixo no
 * rodapé ganha um espaço do tamanho dele no fim da página (`--guide-pad`).
 *
 * "Passo N de M" é anunciado por duas regiões vivas sempre presentes: uma no menu, fora do
 * cartão (que entra e sai de `hidden`), e outra dentro do `<dialog>`, a única que não fica
 * inerte com o modal aberto. Só a do lado ativo tem texto.
 *
 * O cartão é montado com nós do DOM e `textContent`, sem HTML cru (invariante 5).
 */

type BoardState = GuideSnapshot & { dialogOpen: boolean };

export interface GuideHost {
  /** Estado atual do quadro; `null` sem catálogo carregado. */
  snapshot(): BoardState | null;
  /** A carga do catálogo falhou (o `snapshot` é `null` por isso, não por estar carregando). */
  loadFailed(): boolean;
  /** Ao começar um guia: liga o filtro da tarefa, se houver. */
  onStart(task: GuideTaskId): void;
  openPiece(id: string): void;
  /** Abre a primeira peça visível do filtro da tarefa (o "Abrir uma"). */
  openFirst(task: GuideTaskId): void;
}

export interface ArchiveGuide {
  /** Redesenha o cartão e o destaque no próximo quadro (várias chamadas viram uma). */
  sync(): void;
}

const TARGET_CLASS = 'is-guide-target';

/** Controles destacados de cada passo (vários, no caso de ↑ ↓). */
function targetSelector(target: GuideTarget): string {
  const inDialog = (selector: string) => `[data-dialog-body] ${selector}`;
  const selectors: Record<GuideTarget, string> = {
    new: '[data-action="new"]',
    // O anel vai no rótulo do campo (`closest('label')` no `highlight`), sem `:has()`, que
    // lançaria erro no `querySelectorAll` de um navegador sem suporte.
    file: inDialog('[data-field="file"]'),
    title: inDialog('[data-field="title"]'),
    date: inDialog('[data-field="date"]'),
    'title-en': inDialog('[data-field="title-en"]'),
    move: `${inDialog('[data-action="move-up"]')}, ${inDialog('[data-action="move-down"]')}`,
    delete: inDialog('[data-action="delete"]'),
    save: '[data-action="save"]',
    close: inDialog('.admin-dialog__done'),
    list: '[data-list]',
  };
  return selectors[target];
}

/** Elemento com classe e filhos (texto vira nó de texto). */
function node(tag: string, className: string, ...children: (Node | string)[]): HTMLElement {
  const el = document.createElement(tag);
  if (className) {
    el.className = className;
  }
  el.append(...children);
  return el;
}

function actionButton(action: string, label: string): HTMLElement {
  const button = node('button', 'board__btn', label);
  button.setAttribute('type', 'button');
  button.dataset.guideAction = action;
  return button;
}

/** Lista com `role="list"`: o Safari tira o papel do `ul`/`ol` sem marcador (#403). */
function list(tag: 'ul' | 'ol', className: string, items: Node[]): HTMLElement {
  const el = node(tag, className, ...items);
  el.setAttribute('role', 'list');
  return el;
}

/** Marcador do passo (✓ ou o número): decorativo, o texto diz "(feito)" e `aria-current`. */
function marker(text: string): HTMLElement {
  const el = node('span', 'guide__marker', text);
  el.setAttribute('aria-hidden', 'true');
  return el;
}

function heading(text: string): HTMLElement {
  const h = node('h2', 'guide__title', text);
  h.tabIndex = -1;
  h.dataset.guideHeading = '';
  return h;
}

function taskListNodes(byTask: Partial<Record<GuideTaskId, number>>): Node[] {
  const items = GUIDE_TASKS.map((task) => {
    const button = node(
      'button',
      'guide__task',
      node('span', 'guide__task-name', task.name),
      node('span', 'guide__task-desc', task.description)
    );
    button.setAttribute('type', 'button');
    button.dataset.guideAction = 'start';
    button.dataset.guideTask = task.id;
    const pending = byTask[task.id];
    if (pending && task.pendingLabel) {
      button.append(node('span', 'guide__task-count', `${pending} ${task.pendingLabel}`));
    }
    return node('li', '', button);
  });
  return [
    heading('O que você quer fazer?'),
    list('ul', 'guide__tasks', items),
    node('div', 'guide__actions', actionButton('end', 'Fechar')),
  ];
}

function stepNode(label: string, index: number, done: number, hint: string): HTMLElement {
  if (index < done) {
    return node(
      'li',
      'guide__step is-done',
      marker('✓'),
      node('span', '', label, node('span', 'visually-hidden', ' (feito)'))
    );
  }
  const current = index === done;
  const text = node('span', '', current ? node('strong', '', label) : label);
  if (hint) {
    text.append(node('span', 'guide__hint', hint));
  }
  const li = node(
    'li',
    current ? 'guide__step is-current' : 'guide__step',
    marker(String(index + 1)),
    text
  );
  if (current) {
    li.setAttribute('aria-current', 'step');
  }
  return li;
}

function runNodes(run: GuideRun, snap: BoardState): Node[] {
  const task = guideTask(run.task);
  const done = completedSteps(run, snap);
  if (done >= task.steps.length) {
    return [
      heading(task.name),
      list(
        'ol',
        'guide__steps',
        task.steps.map((step, i) => stepNode(step.label, i, done, ''))
      ),
      node('p', 'guide__done', node('strong', '', 'Pronto.'), ` ${task.finished}`),
      node('div', 'guide__actions', actionButton('end', 'Fechar')),
    ];
  }
  const offer = reopenOffer(run, snap);
  const otherOpen = otherOpenText(run, snap);
  const steps = task.steps.map((step, i) =>
    stepNode(step.label, i, done, i === done ? otherOpen || step.hint || '' : '')
  );
  const actions = node('div', 'guide__actions');
  if (done === 0 && task.filter && snap.selectedId === null) {
    actions.append(actionButton('open-one', 'Abrir uma'));
  }
  if (offer) {
    actions.append(actionButton('reopen', offer.label));
  }
  actions.append(actionButton('end', 'Encerrar'), actionButton('list', 'Escolher outro guia'));
  return [heading(task.name), list('ol', 'guide__steps', steps), actions];
}

/** Aviso de quando há outra peça aberta no passo que precisa da peça do guia. */
function otherOpenText(run: GuideRun, snap: BoardState): string {
  const offer = reopenOffer(run, snap);
  return offer?.other
    ? `Você abriu outra peça. Clique em Concluir e depois em “${offer.label}”.`
    : '';
}

/** O que as regiões vivas dizem (e a faixa do modal mostra em tela estreita). */
function announcement(run: GuideRun, snap: BoardState): string {
  const task = guideTask(run.task);
  const done = completedSteps(run, snap);
  const step = task.steps[done];
  if (!step) {
    return `Pronto. ${task.finished}`;
  }
  return `Passo ${done + 1} de ${task.steps.length}: ${otherOpenText(run, snap) || step.label}`;
}

interface GuideParts {
  button: HTMLButtonElement;
  card: HTMLElement;
  status: HTMLElement;
  body: HTMLElement;
  badge: HTMLElement;
  count: HTMLElement;
  navLive: HTMLElement;
}

/** As peças do menu que os Guias usam; falta alguma (outras telas), `null`. */
function findGuideParts(): GuideParts | null {
  const button = document.querySelector('[data-guide-button]');
  const card = document.querySelector('[data-guide-card]');
  const status = card?.querySelector('[data-guide-status]');
  const body = card?.querySelector('[data-guide-body]');
  const badge = button?.querySelector('[data-guide-badge]');
  const count = badge?.querySelector('[data-guide-count]');
  const navLive = document.querySelector('[data-guide-live]');
  const parts = [card, status, body, badge, count, navLive];
  if (!(button instanceof HTMLButtonElement) || !parts.every((el) => el instanceof HTMLElement)) {
    return null;
  }
  return { button, card, status, body, badge, count, navLive } as GuideParts;
}

/** Liga os Guias ao menu lateral; sem o botão ou o cartão (outras telas), não faz nada. */
export function mountArchiveGuide(board: HTMLElement, host: GuideHost): ArchiveGuide | null {
  const parts = findGuideParts();
  if (!parts) {
    return null;
  }
  const { button, card, status, body, badge, count, navLive } = parts;
  const dialogLive = board.querySelector<HTMLElement>('[data-guide-live-dialog]');
  const links = document.querySelector<HTMLElement>('[data-admin-nav] .admin-nav__links');
  // Navegador sem Popover API: o cartão fica no menu, e o passo vai na faixa do modal.
  const canRaise = typeof card.showPopover === 'function';
  const dialogEl = board.querySelector('[data-piece-dialog]');

  let open = false;
  let run: GuideRun | null = null;
  let frame = 0;
  let highlighted: Element[] = [];
  let resizeFrame = 0;

  function setOpen(next: boolean) {
    open = next;
    card.hidden = !next;
    if (links) {
      links.hidden = next;
    }
    button.setAttribute('aria-expanded', String(next));
  }

  const isRaised = () => canRaise && card.matches(':popover-open');

  /** Com o modal aberto, o cartão vai para a camada de cima, no mesmo lugar da tela. */
  function layer(raise: boolean) {
    const raised = isRaised();
    if (raise && !raised) {
      const rect = card.getBoundingClientRect();
      card.style.setProperty('--guide-top', `${rect.top}px`);
      card.style.setProperty('--guide-left', `${rect.left}px`);
      card.style.setProperty('--guide-width', `${rect.width}px`);
      card.popover = 'manual';
      card.showPopover();
    } else if (!raise && raised) {
      card.hidePopover();
      card.removeAttribute('popover');
    }
  }

  /**
   * O cartão, onde está, cabe inteiro na tela e não cruza o retângulo do modal aberto (então pode
   * ficar por cima). Por cima ele fica inerte e não rola: cortado, esconderia o passo. A altura é
   * a do conteúdo (`scrollHeight`), não a da caixa.
   */
  function fitsBesideDialog(): boolean {
    if (!(dialogEl instanceof HTMLElement)) {
      return false;
    }
    const a = card.getBoundingClientRect();
    const bottom = a.top + card.scrollHeight;
    const b = dialogEl.getBoundingClientRect();
    const fits = a.top >= 0 && bottom <= window.innerHeight;
    return fits && (a.right <= b.left || b.right <= a.left || bottom <= b.top || b.bottom <= a.top);
  }

  /** Escreve só na região viva do lado ativo (o modal, se aberto), e só quando o texto muda. */
  function announce(text: string, dialogOpen: boolean) {
    const active = dialogOpen && dialogLive ? dialogLive : navLive;
    for (const region of [navLive, dialogLive]) {
      const next = region === active ? text : '';
      if (region && region.textContent !== next) {
        region.textContent = next;
      }
    }
  }

  function highlight(targets: Element[]) {
    for (const el of highlighted) {
      el.classList.remove(TARGET_CLASS);
    }
    for (const el of targets) {
      el.classList.add(TARGET_CLASS);
    }
    highlighted = targets;
  }

  /** Troca o miolo do cartão só se mudou, e devolve o foco ao botão equivalente. */
  function setBody(nodes: Node[]) {
    const holder = node('div', '', ...nodes);
    // Todo passo que muda troca o texto (✓, número, dica, botões): mesmo texto, nada a redesenhar.
    if (body.dataset.view === holder.textContent) {
      return;
    }
    const focused = document.activeElement;
    const action =
      focused instanceof HTMLElement && body.contains(focused)
        ? focused.dataset.guideAction
        : undefined;
    body.replaceChildren(...holder.childNodes);
    body.dataset.view = body.textContent ?? '';
    if (action) {
      body.querySelector<HTMLElement>(`[data-guide-action="${action}"]`)?.focus();
    }
  }

  /** Passo atual: status, regiões vivas, cartão e o anel no controle. */
  function renderRun(current: GuideRun, snap: BoardState) {
    run = trackPiece(current, snap);
    const task = guideTask(run.task);
    const done = completedSteps(run, snap);
    status.textContent =
      done >= task.steps.length ? 'Pronto.' : `Passo ${done + 1} de ${task.steps.length}`;
    announce(announcement(run, snap), snap.dialogOpen);
    setBody(runNodes(run, snap));
    const target = currentTarget(run, snap, snap.dialogOpen);
    const found = target ? [...board.querySelectorAll(targetSelector(target))] : [];
    highlight(target === 'file' ? found.map((el) => el.closest('label') ?? el) : found);
  }

  function render() {
    frame = 0;
    const snap = host.snapshot();
    const suggestions = snap ? guideSuggestions(snap.manifest) : { total: 0, byTask: {} };
    badge.hidden = suggestions.total === 0;
    count.textContent = String(suggestions.total);
    if (open && run && snap) {
      renderRun(run, snap);
    } else {
      highlight([]);
      announce('', false);
      status.textContent = '';
      if (open) {
        setBody(taskListNodes(suggestions.byTask));
      }
    }
    const guiding = Boolean(open && run && snap?.dialogOpen);
    layer(guiding && canRaise && fitsBesideDialog());
    // Espaço no fim da página do tamanho do cartão (+16px da borda): em tela estreita o cartão
    // fixo no rodapé não esconde as últimas peças nem a barra do pé (`--guide-pad` no SCSS).
    document.body.style.setProperty('--guide-pad', open ? `${card.offsetHeight + 16}px` : '0px');
    // Cartão fora do modal (não cabe inteiro, cruzaria o modal, ou sem Popover API): o passo vira
    // a faixa visível, grudada no topo da área que rola; o `scroll-padding-top` dessa área leva a
    // altura dela, para o campo que recebe o foco não ficar escondido embaixo.
    const strip = guiding && !isRaised();
    dialogLive?.classList.toggle('visually-hidden', !strip);
    dialogLive?.parentElement?.style.setProperty(
      'scroll-padding-top',
      strip && dialogLive ? `${dialogLive.offsetHeight}px` : ''
    );
  }

  function sync() {
    if (!frame) {
      frame = requestAnimationFrame(render);
    }
  }

  function focusHeading() {
    body.querySelector<HTMLElement>('[data-guide-heading]')?.focus();
  }

  function end() {
    run = null;
    setOpen(false);
    render();
    button.focus();
  }

  function showList() {
    run = null;
    setOpen(true);
    render();
    focusHeading();
  }

  function start(task: string | undefined) {
    const snap = host.snapshot();
    if (!isGuideTaskId(task)) {
      return;
    }
    if (!snap) {
      // Sem catálogo: diz por que nada aconteceu (carregando, ou a carga falhou).
      status.textContent = host.loadFailed()
        ? 'Não consegui carregar o Acervo. Recarregue a página.'
        : 'O Acervo ainda está carregando.';
      announce(status.textContent, false);
      return;
    }
    run = startGuide(task, snap.manifest);
    host.onStart(task);
    render();
    focusHeading();
  }

  const actions: Record<string, (target: HTMLElement) => void> = {
    end,
    list: showList,
    start: (target) => start(target.dataset.guideTask),
    'open-one': () => run && host.openFirst(run.task),
    reopen: () => run?.pieceId && host.openPiece(run.pieceId),
  };

  button.addEventListener('click', () => (open ? end() : showList()));

  card.addEventListener('click', (event) => {
    const target = (event.target as HTMLElement).closest<HTMLElement>('[data-guide-action]');
    const action = target?.dataset.guideAction;
    if (target && action && actions[action]) {
      actions[action](target);
    }
  });

  card.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      end();
    }
  });

  // A janela mudou de tamanho: no próximo quadro (um por quadro, enquanto ela é arrastada) o
  // cartão desce e é medido de novo antes da pintura, sem piscar.
  window.addEventListener('resize', () => {
    if (!resizeFrame) {
      resizeFrame = requestAnimationFrame(() => {
        resizeFrame = 0;
        layer(false);
        render();
      });
    }
  });

  setOpen(false);
  render();
  return { sync };
}
