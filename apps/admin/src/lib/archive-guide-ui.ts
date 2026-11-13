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
import { escapeHtml } from './board-ui';

/**
 * Botão "Guias" e cartão de passos no menu lateral (#380). O cartão ocupa o lugar dos links do
 * menu; com o modal da peça aberto, ele sobe para a camada de cima (popover) para continuar
 * visível sobre o fundo escurecido. Lá ele fica inerte (o modal prende o foco): os botões dele
 * só valem com o modal fechado, e o texto do passo diz isso quando precisa.
 */

export interface GuideHost {
  /** Estado atual do quadro; `null` sem catálogo carregado. */
  snapshot(): (GuideSnapshot & { dialogOpen: boolean }) | null;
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
function targetElements(board: HTMLElement, target: GuideTarget, dialogOpen: boolean): Element[] {
  const selectors: Record<GuideTarget, string> = {
    new: '[data-action="new"]',
    file: '[data-inspector] label:has(> [data-field="file"])',
    title: '[data-inspector] [data-field="title"]',
    date: '[data-inspector] [data-field="date"]',
    'title-en': '[data-inspector] [data-field="title-en"]',
    move: '[data-inspector] [data-action="move-up"], [data-inspector] [data-action="move-down"]',
    delete: '[data-inspector] [data-action="delete"]',
    save: dialogOpen
      ? '[data-inspector] [data-dialog-close].admin-dialog__done'
      : '[data-action="save"]',
    list: '[data-list]',
  };
  return [...board.querySelectorAll(selectors[target])];
}

function taskListMarkup(byTask: Partial<Record<GuideTaskId, number>>): string {
  const items = GUIDE_TASKS.map((task) => {
    const pending = byTask[task.id];
    const count =
      pending && task.pendingLabel
        ? `<span class="guide__task-count">${pending} ${escapeHtml(task.pendingLabel)}</span>`
        : '';
    return `<li><button type="button" class="guide__task" data-guide-action="start" data-guide-task="${task.id}">
        <span class="guide__task-name">${escapeHtml(task.name)}</span>
        <span class="guide__task-desc">${escapeHtml(task.description)}</span>${count}
      </button></li>`;
  }).join('');
  return `<h2 class="guide__title" tabindex="-1" data-guide-heading>O que você quer fazer?</h2>
    <ul class="guide__tasks">${items}</ul>
    <div class="guide__actions">
      <button type="button" class="board__btn" data-guide-action="end">Fechar</button>
    </div>`;
}

function runMarkup(run: GuideRun, snap: GuideSnapshot & { dialogOpen: boolean }): string {
  const task = guideTask(run.task);
  const done = completedSteps(run, snap);
  const finished = done >= task.steps.length;
  const offer = finished ? null : reopenOffer(run, snap);
  const steps = task.steps
    .map((step, index) => {
      if (index < done) {
        return `<li class="guide__step is-done"><span class="guide__marker" aria-hidden="true">✓</span><span>${escapeHtml(step.label)}<span class="visually-hidden"> (feito)</span></span></li>`;
      }
      const current = index === done;
      let hint = current && step.hint ? step.hint : '';
      if (current && offer?.other) {
        hint = `Você abriu outra peça. Clique em Concluir e depois em “${offer.label}”.`;
      }
      const label = current ? `<strong>${escapeHtml(step.label)}</strong>` : escapeHtml(step.label);
      return `<li class="guide__step${current ? ' is-current' : ''}"${current ? ' aria-current="step"' : ''}><span class="guide__marker" aria-hidden="true">${index + 1}</span><span>${label}${hint ? `<span class="guide__hint">${escapeHtml(hint)}</span>` : ''}</span></li>`;
    })
    .join('');
  const canOpenOne = !finished && done === 0 && task.filter && snap.selectedId === null;
  const extra = [
    canOpenOne
      ? '<button type="button" class="board__btn" data-guide-action="open-one">Abrir uma</button>'
      : '',
    offer
      ? `<button type="button" class="board__btn" data-guide-action="reopen">${escapeHtml(offer.label)}</button>`
      : '',
  ].join('');
  const footer = finished
    ? `<p class="guide__done"><strong>Pronto.</strong> ${escapeHtml(task.finished)}</p>
      <div class="guide__actions"><button type="button" class="board__btn" data-guide-action="end">Fechar</button></div>`
    : `<div class="guide__actions">${extra}
        <button type="button" class="board__btn" data-guide-action="end">Encerrar</button>
        <button type="button" class="board__btn" data-guide-action="list">Escolher outro guia</button>
      </div>`;
  return `<h2 class="guide__title" tabindex="-1" data-guide-heading>${escapeHtml(task.name)}</h2>
    <ol class="guide__steps">${steps}</ol>
    ${footer}`;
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
  function layer(dialogOpen: boolean) {
    const raised = card.matches(':popover-open');
    if (dialogOpen && open && !raised) {
      const rect = card.getBoundingClientRect();
      card.style.setProperty('--guide-top', `${rect.top}px`);
      card.style.setProperty('--guide-left', `${rect.left}px`);
      card.style.setProperty('--guide-width', `${rect.width}px`);
      card.popover = 'manual';
      card.showPopover();
    } else if ((!dialogOpen || !open) && raised) {
      card.hidePopover();
      card.removeAttribute('popover');
    }
  }

  function highlight(targets: Element[]) {
    for (const el of highlighted) {
      if (!targets.includes(el)) {
        el.classList.remove(TARGET_CLASS);
      }
    }
    for (const el of targets) {
      el.classList.add(TARGET_CLASS);
    }
    highlighted = targets;
  }

  /** Troca o miolo do cartão só se mudou, e devolve o foco ao botão equivalente. */
  function setBody(html: string) {
    if (body.dataset.html === html) {
      return;
    }
    const focused = document.activeElement;
    const action =
      focused instanceof HTMLElement && body.contains(focused)
        ? focused.dataset.guideAction
        : undefined;
    body.innerHTML = html;
    body.dataset.html = html;
    if (action) {
      body.querySelector<HTMLElement>(`[data-guide-action="${action}"]`)?.focus();
    }
  }

  function render() {
    frame = 0;
    const snap = host.snapshot();
    const suggestions = snap ? guideSuggestions(snap.manifest) : { total: 0, byTask: {} };
    badge.hidden = suggestions.total === 0;
    requireIn(badge, '[data-guide-count]').textContent = String(suggestions.total);
    if (!open) {
      highlight([]);
      layer(false);
      return;
    }
    if (!run || !snap) {
      status.textContent = '';
      setBody(taskListMarkup(suggestions.byTask));
      highlight([]);
      layer(snap?.dialogOpen ?? false);
      return;
    }
    run = trackPiece(run, snap);
    const task = guideTask(run.task);
    const done = completedSteps(run, snap);
    const finished = done >= task.steps.length;
    status.textContent = finished ? 'Pronto.' : `Passo ${done + 1} de ${task.steps.length}`;
    setBody(runMarkup(run, snap));
    highlight(finished ? [] : targetElements(board, task.steps[done].target, snap.dialogOpen));
    layer(snap.dialogOpen);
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

  button.addEventListener('click', () => (open ? end() : showList()));

  card.addEventListener('click', (event) => {
    const target = (event.target as HTMLElement).closest<HTMLElement>('[data-guide-action]');
    const action = target?.dataset.guideAction;
    if (action === 'end') {
      end();
    } else if (action === 'list') {
      showList();
    } else if (action === 'start' && isGuideTaskId(target?.dataset.guideTask)) {
      const snap = host.snapshot();
      if (!snap) {
        return;
      }
      run = startGuide(target.dataset.guideTask, snap.manifest);
      host.onStart(run.task);
      render();
      focusHeading();
    } else if (action === 'open-one' && run) {
      host.openFirst(run.task);
    } else if (action === 'reopen' && run?.pieceId) {
      host.openPiece(run.pieceId);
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
