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

/** Rodapé do modal: os botões do quadro (já montados) e o "Concluir", que fecha. */
export function dialogNavMarkup(buttons: string): string {
  return `<footer class="admin-dialog__nav">
        ${buttons}
        <button type="button" class="board__btn admin-dialog__done" data-dialog-close>Concluir</button>
      </footer>`;
}
