/**
 * Markup da tabela do admin (#379), para o `DataTable.astro` e os quadros que o usam.
 *
 * As linhas chegam prontas (cada quadro sabe as suas colunas) e já escapadas por
 * quem as monta; aqui só o cabeçalho, a legenda e a linha de "vazio".
 */
import { escapeHtml } from './board-ui';

export interface DataTableColumn {
  label: string;
  /** Classe da coluna (ex.: `data-table__num`), repetida no `<th>`. */
  className?: string;
  /** Rótulo só para leitor de tela (ex.: a coluna das caixas de seleção). */
  hiddenLabel?: boolean;
}

export interface DataTableOptions {
  /** Legenda da tabela, só para leitor de tela. */
  caption: string;
  columns: readonly DataTableColumn[];
  /** `<tr>` já montados; vazio mostra `emptyLabel`. */
  rows: string;
  emptyLabel: string;
}

function headerCell({ label, className, hiddenLabel }: DataTableColumn): string {
  const cls = className ? ` class="${escapeHtml(className)}"` : '';
  const text = escapeHtml(label);
  const content = hiddenLabel ? `<span class="visually-hidden">${text}</span>` : text;
  return `<th scope="col"${cls}>${content}</th>`;
}

export function dataTableMarkup({ caption, columns, rows, emptyLabel }: DataTableOptions): string {
  const body =
    rows ||
    `<tr><td colspan="${columns.length}" class="data-table__empty">${escapeHtml(emptyLabel)}</td></tr>`;
  return `<table class="data-table">
      <caption class="visually-hidden">${escapeHtml(caption)}</caption>
      <thead><tr>${columns.map(headerCell).join('')}</tr></thead>
      <tbody>${body}</tbody>
    </table>`;
}
