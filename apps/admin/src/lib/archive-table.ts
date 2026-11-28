import type { ArchiveItem, ArchiveManifest } from '@gabi/catalog';
import { storedText } from './board-ui';

/**
 * Lógica pura da Tabela do Acervo (#379): filtros do que falta e rótulos da seleção em lote. Sem
 * DOM, para o teste unitário. Contagem de alterações e navegação do modal, comuns a todas as
 * tabelas do admin, ficam em `@lib/data-table`.
 */

export type ArchiveFilter = 'all' | 'no-date' | 'no-client' | 'no-en';

/** Título com que "Nova peça" cria a peça; o guia de peça nova não o conta como escrito (#380). */
export const NEW_PIECE_TITLE = 'Nova peça';

/** Os botões de filtro; `id` e `label` entram crus no markup, por isso só constantes (#458). */
export const ARCHIVE_FILTERS = [
  { id: 'all', label: 'Todas' },
  { id: 'no-date', label: 'Sem data' },
  { id: 'no-client', label: 'Sem cliente' },
  { id: 'no-en', label: 'Sem inglês' },
] as const satisfies readonly { id: ArchiveFilter; label: string }[];

export function isArchiveFilter(value: string | undefined): value is ArchiveFilter {
  return ARCHIVE_FILTERS.some((filter) => filter.id === value);
}

/** A peça entra no filtro? "Sem inglês" = sem título EN gravado (o site cai no PT, ADR 013). */
export function matchesArchiveFilter(item: ArchiveItem, filter: ArchiveFilter): boolean {
  switch (filter) {
    case 'no-date':
      return !item.date?.trim();
    case 'no-client':
      return !item.client?.trim();
    case 'no-en':
      return !storedText(item.title, 'en').trim();
    default:
      return true;
  }
}

/** Quantas peças do catálogo carregado caem em cada filtro. */
export function archiveFilterCounts(manifest: ArchiveManifest): Record<ArchiveFilter, number> {
  const counts: Record<ArchiveFilter, number> = {
    all: 0,
    'no-date': 0,
    'no-client': 0,
    'no-en': 0,
  };
  for (const id of manifest.order) {
    const item = manifest.items[id];
    if (!item) {
      continue;
    }
    for (const { id: filter } of ARCHIVE_FILTERS) {
      if (matchesArchiveFilter(item, filter)) {
        counts[filter] += 1;
      }
    }
  }
  return counts;
}

const plural = (count: number, one: string, many: string) => (count === 1 ? one : many);

export function selectedLabel(count: number): string {
  return `${count} ${plural(count, 'selecionada', 'selecionadas')}`;
}

export function deletePiecesLabel(count: number): string {
  return `Apagar ${count} ${plural(count, 'peça', 'peças')}`;
}

/**
 * Texto do `confirm` de "Apagar N peças": até 8 nomes e, se a busca ou o filtro escondem alguma
 * das marcadas, quantas (#427). As marcas escondidas continuam valendo, como na `main`.
 */
export function bulkDeleteMessage(titles: readonly string[], hidden: number): string {
  const extra = titles.length > 8 ? `\n… e mais ${titles.length - 8}` : '';
  const who =
    titles.length === 1
      ? 'Ela está escondida'
      : `${hidden} ${plural(hidden, 'delas está escondida', 'delas estão escondidas')}`;
  const note = hidden ? `\n\n${who} pela busca ou pelo filtro.` : '';
  return `${deletePiecesLabel(titles.length)}?\n\n${titles.slice(0, 8).join('\n')}${extra}${note}`;
}
