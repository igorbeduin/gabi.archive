/**
 * Markup da tabela do admin (#379), para o `DataTable.astro` e os quadros que o usam.
 *
 * As linhas chegam prontas (cada quadro sabe as suas colunas e escapa o texto delas); aqui só o
 * cabeçalho, a legenda, a linha de "vazio" e a célula da peça. Também a lógica
 * pura comum aos quadros em tabela + modal (contagem de alterações, rótulos do Salvar,
 * posição e Anterior/Próxima), sem DOM, para o teste unitário.
 */
import { isLocalizedObject, type Localized } from '@gabi/catalog';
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
  /**
   * `<tr>` já montados pelo quadro, que escapa o texto deles (markup confiável); vazio mostra
   * `emptyLabel`.
   */
  rows: string;
  emptyLabel: string;
}

function headerCell({ label, className, hiddenLabel }: DataTableColumn): string {
  const cls = className ? ` class="${escapeHtml(className)}"` : '';
  const text = escapeHtml(label);
  const content = hiddenLabel ? `<span class="visually-hidden">${text}</span>` : text;
  return `<th scope="col"${cls}>${content}</th>`;
}

/**
 * Célula da coluna Peça (#379, #411), Projeto (#412) ou Faixa (#413): o botão que abre o modal
 * (o caminho do teclado), com a miniatura (`thumb`, markup confiável montado pelo quadro), o
 * título e a linha de baixo (`meta`, o id por padrão). `modifier` é a variante da miniatura, só
 * as constantes; sem `thumb`, a célula fica só com o texto (Faixa da Música, #413). `id`, `title`
 * e `meta` chegam crus, do banco, e são escapados aqui (#458): quem chama não escapa antes.
 */
export function pieceCellMarkup(
  id: string,
  title: string,
  thumb: string,
  modifier?: 'contain' | 'wide',
  meta = id
): string {
  return [
    `<td><button type="button" class="data-table__piece" data-action="select" data-id="${escapeHtml(id)}">`,
    thumb
      ? `<span class="data-table__thumb${modifier ? ` data-table__thumb--${modifier}` : ''}">${thumb}</span>`
      : '',
    `<span class="data-table__name"><span data-item-title>${escapeHtml(title)}</span><span class="data-table__id">${escapeHtml(meta)}</span></span>`,
    '</button></td>',
  ].join('');
}

/** A tabela inteira: legenda, cabeçalho e `rows` (markup confiável, ver `DataTableOptions`). */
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

/** Lista ordenada de um quadro (o `order` + `items` dos manifestos do admin). */
export interface OrderedList {
  order: readonly string[];
  items: Readonly<Record<string, unknown>>;
}

/**
 * JSON de um item para comparar: `{ pt }` sem inglês vale o texto puro (#427). Apagar o EN de um
 * título no formato antigo (`string`) deixa `{ pt }`, que o site lê igual ao texto.
 */
const comparable = (item: unknown) =>
  JSON.stringify(item, (_key, value: Localized<string | string[]>) =>
    isLocalizedObject(value) && !value.en?.length ? value.pt : value
  );

/**
 * Alterações entre o que foi carregado (ou salvo por último) e a lista atual (#379): cada item
 * novo, apagado ou editado conta um, e a ordem dos que ficaram, se mudou, conta mais um. Desfazer
 * a edição volta a zero, também a do título em inglês (#427).
 */
export function countListChanges(base: OrderedList, current: OrderedList): number {
  const ids = new Set([...Object.keys(base.items), ...Object.keys(current.items)]);
  let changes = 0;
  for (const id of ids) {
    const before = base.items[id];
    const after = current.items[id];
    if (!before || !after || comparable(before) !== comparable(after)) {
      changes += 1;
    }
  }
  const kept = (order: readonly string[], other: OrderedList) =>
    order.filter((id) => other.items[id]);
  if (kept(base.order, current).join('\n') !== kept(current.order, base).join('\n')) {
    changes += 1;
  }
  return changes;
}

const plural = (count: number, one: string, many: string) => (count === 1 ? one : many);

/** Texto do Salvar do cabeçalho, com a contagem de alterações. */
export function saveLabel(changes: number): string {
  return changes > 0 ? `Salvar ${changes} ${plural(changes, 'alteração', 'alterações')}` : 'Salvar';
}

/** O Salvar durante o save (#794), com o indicador; também o que a região viva anuncia. */
export const SAVING_LABEL = 'Salvando…';
/** A barra do pé durante o save (#794), no lugar de "N alterações não salvas". */
export const SAVING_STATUS = 'Salvando no R2…';
/** Junto do campo de arquivo enquanto o envio dura (#794). */
export const UPLOADING_LABEL = 'Enviando…';

/** Texto da barra fixa do pé. */
export function unsavedLabel(changes: number): string {
  return `${changes} ${plural(changes, 'alteração não salva', 'alterações não salvas')}`;
}

/** "Posição N de M" na ordem do catálogo. */
export function positionLabel(order: readonly string[], id: string): string {
  return `Posição ${order.indexOf(id) + 1} de ${order.length}`;
}

/**
 * O item anterior (`-1`) ou o próximo (`1`) entre os visíveis, seguindo a ordem do catálogo. O
 * item aberto pode ter saído da lista visível (ex.: ganhou data em "Sem data"): a busca parte da
 * posição dele no catálogo. Sem vizinho, `null`.
 */
export function neighborId(
  order: readonly string[],
  visible: ReadonlySet<string>,
  id: string,
  dir: -1 | 1
): string | null {
  const start = order.indexOf(id);
  if (start < 0) {
    return null;
  }
  for (let i = start + dir; i >= 0 && i < order.length; i += dir) {
    if (visible.has(order[i])) {
      return order[i];
    }
  }
  return null;
}
