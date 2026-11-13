import type { ArchiveItem, ArchiveManifest } from '@gabi/catalog';
import { storedText } from './board-ui';

/**
 * Lógica pura da Tabela do Acervo (#379): filtros do que falta, contagem de alterações, rótulos e
 * navegação Anterior/Próxima do modal. Sem DOM, para o teste unitário.
 */

export type ArchiveFilter = 'all' | 'no-date' | 'no-client' | 'no-en';

export const ARCHIVE_FILTERS: readonly { id: ArchiveFilter; label: string }[] = [
  { id: 'all', label: 'Todas' },
  { id: 'no-date', label: 'Sem data' },
  { id: 'no-client', label: 'Sem cliente' },
  { id: 'no-en', label: 'Sem inglês' },
];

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

/**
 * Alterações entre o que foi carregado (ou salvo por último) e a lista atual: cada peça nova,
 * apagada ou editada conta uma, e a ordem das que ficaram, se mudou, conta mais uma. Desfazer a
 * edição volta a zero.
 */
export function countArchiveChanges(base: ArchiveManifest, current: ArchiveManifest): number {
  const ids = new Set([...Object.keys(base.items), ...Object.keys(current.items)]);
  let changes = 0;
  for (const id of ids) {
    const before = base.items[id];
    const after = current.items[id];
    if (!before || !after || JSON.stringify(before) !== JSON.stringify(after)) {
      changes += 1;
    }
  }
  const kept = (order: string[], other: ArchiveManifest) => order.filter((id) => other.items[id]);
  if (kept(base.order, current).join('\n') !== kept(current.order, base).join('\n')) {
    changes += 1;
  }
  return changes;
}

const plural = (count: number, one: string, many: string) => (count === 1 ? one : many);

export function saveLabel(changes: number): string {
  return changes > 0 ? `Salvar ${changes} ${plural(changes, 'alteração', 'alterações')}` : 'Salvar';
}

export function unsavedLabel(changes: number): string {
  return `${changes} ${plural(changes, 'alteração não salva', 'alterações não salvas')}`;
}

export function selectedLabel(count: number): string {
  return `${count} ${plural(count, 'selecionada', 'selecionadas')}`;
}

export function deletePiecesLabel(count: number): string {
  return `Apagar ${count} ${plural(count, 'peça', 'peças')}`;
}

/** "Posição N de M" na ordem do catálogo. */
export function positionLabel(order: readonly string[], id: string): string {
  return `Posição ${order.indexOf(id) + 1} de ${order.length}`;
}

/**
 * A peça anterior (`-1`) ou a próxima (`1`) entre as visíveis, seguindo a ordem do catálogo. A
 * peça aberta pode ter saído do filtro (ex.: ganhou data em "Sem data"): a busca parte da
 * posição dela no catálogo. Sem vizinha, `null`.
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
