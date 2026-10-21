/**
 * Toast de save. As boards não apagam bytes substituídos ou removidos: o site
 * público é SSG e continua apontando para as chaves antigas até o próximo
 * build (#42). Nem o save nem o deploy limpam esses órfãos; a limpeza é
 * separada.
 */
export const SAVED_TOAST =
  'Salvo no R2. Os arquivos antigos continuam no bucket (o site no ar os usa até o próximo deploy).';

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const toastTimers = new WeakMap<HTMLElement, number>();

/** `durationMs` maior para avisos que a pessoa precisa ler (ex.: o que falhou no save). */
export function showToast(root: HTMLElement, message: string, durationMs = 2600): void {
  const toast = root.querySelector('[data-toast]');
  if (!(toast instanceof HTMLElement)) {
    return;
  }
  // Um toast anterior não pode esconder este antes da hora.
  window.clearTimeout(toastTimers.get(toast));
  toast.textContent = message;
  toast.classList.add('is-visible');
  toastTimers.set(
    toast,
    window.setTimeout(() => toast.classList.remove('is-visible'), durationMs)
  );
}

export function moveId(order: string[], id: string, dir: -1 | 1): string[] {
  const index = order.indexOf(id);
  const nextIndex = index + dir;
  if (index < 0 || nextIndex < 0 || nextIndex >= order.length) {
    return order;
  }
  const next = order.slice();
  const swap = next[index];
  next[index] = next[nextIndex];
  next[nextIndex] = swap;
  return next;
}

export function uniqueId(base: string, taken: Set<string>): string {
  if (!taken.has(base)) {
    return base;
  }
  let n = 2;
  while (taken.has(`${base}-${n}`)) {
    n += 1;
  }
  return `${base}-${n}`;
}

/** Add `id` to `selected` if missing, otherwise remove it. Mutates and returns the same Set. */
export function toggleInSet(selected: Set<string>, id: string): Set<string> {
  if (selected.has(id)) {
    selected.delete(id);
  } else {
    selected.add(id);
  }
  return selected;
}

/** Add every currently visible id to `selected`. Hidden ids already selected stay selected. */
export function selectVisible(selected: Set<string>, visibleIds: string[]): Set<string> {
  for (const id of visibleIds) {
    selected.add(id);
  }
  return selected;
}

/** Drop every id from the bulk-selection set. */
export function clearSelection(selected: Set<string>): Set<string> {
  selected.clear();
  return selected;
}

export function bulkDeleteLabel(count: number): string {
  return count === 1 ? 'Apagar 1 item' : `Apagar ${count} itens`;
}
