import {
  completedSteps,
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
 * só valem com o modal fechado, e o texto do passo diz isso quando precisa.
 *
 * O cartão é montado com nós do DOM e `textContent`, sem HTML cru (invariante 5).
 */

type BoardState = GuideSnapshot & { dialogOpen: boolean };

export interface GuideHost {
  /** Estado atual do quadro; `null` sem catálogo carregado. */
  snapshot(): BoardState | null;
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
function targetSelector(target: GuideTarget, dialogOpen: boolean): string {
  const inspector = (selector: string) => `[data-inspector] ${selector}`;
  const selectors: Record<GuideTarget, string> = {
    new: '[data-action="new"]',
    file: inspector('label:has(> [data-field="file"])'),
    title: inspector('[data-field="title"]'),
    date: inspector('[data-field="date"]'),
    'title-en': inspector('[data-field="title-en"]'),
    move: `${inspector('[data-action="move-up"]')}, ${inspector('[data-action="move-down"]')}`,
    delete: inspector('[data-action="delete"]'),
    save: dialogOpen ? inspector('.admin-dialog__done') : '[data-action="save"]',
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
    node('ul', 'guide__tasks', ...items),
    node('div', 'guide__actions', actionButton('end', 'Fechar')),
  ];
}

function stepNode(label: string, index: number, done: number, hint: string): HTMLElement {
  if (index < done) {
    return node(
      'li',
      'guide__step is-done',
      node('span', 'guide__marker', '✓'),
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
    node('span', 'guide__marker', String(index + 1)),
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
      node('ol', 'guide__steps', ...task.steps.map((step, i) => stepNode(step.label, i, done, ''))),
      node('p', 'guide__done', node('strong', '', 'Pronto.'), ` ${task.finished}`),
      node('div', 'guide__actions', actionButton('end', 'Fechar')),
    ];
  }
  const offer = reopenOffer(run, snap);
  const otherOpen = offer?.other
    ? `Você abriu outra peça. Clique em Concluir e depois em “${offer.label}”.`
    : '';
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
  return [heading(task.name), node('ol', 'guide__steps', ...steps), actions];
}

function requireIn<T extends HTMLElement>(root: ParentNode, selector: string): T {
  const el = root.querySelector(selector);
  if (!(el instanceof HTMLElement)) {
    throw new Error(`Falta ${selector} nos Guias`);
  }
  return el as T;
}

/** Liga os Guias ao menu lateral; sem o botão (outras telas), não faz nada. */
export function mountArchiveGuide(board: HTMLElement, host: GuideHost): ArchiveGuide | null {
  const found = document.querySelector('[data-guide-button]');
  if (!(found instanceof HTMLButtonElement)) {
    return null;
  }
  const button: HTMLButtonElement = found;
  const card = requireIn(document, '[data-guide-card]');
  const status = requireIn(card, '[data-guide-status]');
  const body = requireIn(card, '[data-guide-body]');
  const badge = requireIn(button, '[data-guide-badge]');
  const count = requireIn(badge, '[data-guide-count]');
  const links = document.querySelector<HTMLElement>('[data-admin-nav] .admin-nav__links');

  let open = false;
  let run: GuideRun | null = null;
  let frame = 0;
  let highlighted: Element[] = [];

  function setOpen(next: boolean) {
    open = next;
    card.hidden = !next;
    if (links) {
      links.hidden = next;
    }
    button.setAttribute('aria-expanded', String(next));
  }

  /** Com o modal aberto, o cartão vai para a camada de cima, no mesmo lugar da tela. */
  function layer(raise: boolean) {
    const raised = card.matches(':popover-open');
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

  /** Passo atual: status, cartão e o anel no controle. */
  function renderRun(current: GuideRun, snap: BoardState) {
    run = trackPiece(current, snap);
    const task = guideTask(run.task);
    const done = completedSteps(run, snap);
    const finished = done >= task.steps.length;
    status.textContent = finished ? 'Pronto.' : `Passo ${done + 1} de ${task.steps.length}`;
    setBody(runNodes(run, snap));
    const selector = finished ? '' : targetSelector(task.steps[done].target, snap.dialogOpen);
    highlight(selector ? [...board.querySelectorAll(selector)] : []);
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
      status.textContent = '';
      if (open) {
        setBody(taskListNodes(suggestions.byTask));
      }
    }
    layer(open && Boolean(snap?.dialogOpen));
  }

  function sync() {
    if (!frame) {
      frame = requestAnimationFrame(render);
    }
  }

  function focusHeading() {
    requireIn(body, '[data-guide-heading]').focus();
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
    if (!snap || !isGuideTaskId(task)) {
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

  setOpen(false);
  render();
  return { sync };
}
