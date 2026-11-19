/**
 * Ligação do `AdminDialog.astro` (#379), reaproveitável pelos outros quadros.
 *
 * `<dialog>` com `showModal()`: o foco fica preso e o fundo fica inerte sem código.
 * Fecha no Esc (nativo), no X e no "Concluir" (`data-dialog-close`) e no clique no
 * fundo escuro; ao fechar, chama `onClose` (o quadro devolve o foco à linha).
 */
import { escapeHtml } from './board-ui';

export interface AdminDialog {
  open(): void;
  close(): void;
  readonly isOpen: boolean;
}

export function bindAdminDialog(dialog: HTMLDialogElement, onClose: () => void): AdminDialog {
  dialog.addEventListener('click', (event) => {
    const el = event.target;
    // O clique no fundo cai no próprio <dialog>, fora da folha (o corpo ocupa a folha toda).
    if (el === dialog || (el instanceof Element && el.closest('[data-dialog-close]'))) {
      dialog.close();
    }
  });
  dialog.addEventListener('close', onClose);
  return {
    open() {
      if (!dialog.open) {
        dialog.showModal();
      }
    },
    close() {
      dialog.close();
    },
    get isOpen() {
      return dialog.open;
    },
  };
}

/** Cabeçalho do modal: título (o `labelledby` do `AdminDialog`) e o X. */
export function dialogHeadMarkup(titleId: string, title: string): string {
  return `<header class="admin-dialog__head">
        <h2 id="${escapeHtml(titleId)}" data-dialog-title>${escapeHtml(title)}</h2>
        <button type="button" class="admin-dialog__x" data-dialog-close aria-label="Fechar">×</button>
      </header>`;
}

/** Anterior e Próxima, os botões do rodapé dos quadros em tabela (`prev`, `next`). */
export const DIALOG_STEP_BUTTONS =
  '<button type="button" class="board__btn" data-action="prev">Anterior</button><button type="button" class="board__btn" data-action="next">Próxima</button>';

/**
 * Rodapé do modal: os botões do quadro e o "Concluir", que fecha. `buttons` é markup confiável,
 * constante do quadro (ex.: `DIALOG_STEP_BUTTONS`), nunca texto do banco.
 */
export function dialogNavMarkup(buttons: string): string {
  return `<footer class="admin-dialog__nav">
        ${buttons}
        <button type="button" class="board__btn admin-dialog__done" data-dialog-close>Concluir</button>
      </footer>`;
}

/**
 * Linha de ordem do modal, logo abaixo do cabeçalho: "Posição N de M", ↑ ↓ e o Apagar do item
 * aberto (`data-position`, `move-up`, `move-down`, `delete`).
 */
export function dialogOrderMarkup(position: string, deleteLabel: string): string {
  return [
    `<div class="admin-dialog__order"><span data-position>${escapeHtml(position)}</span>`,
    '<button type="button" class="board__btn" data-action="move-up" aria-label="Mover para cima">↑</button>',
    '<button type="button" class="board__btn" data-action="move-down" aria-label="Mover para baixo">↓</button>',
    `<button type="button" class="board__btn board__btn--danger" data-action="delete">${escapeHtml(deleteLabel)}</button></div>`,
  ].join('');
}
