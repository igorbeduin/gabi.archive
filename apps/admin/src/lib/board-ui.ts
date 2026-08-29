export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function showToast(root: HTMLElement, message: string): void {
  const toast = root.querySelector('[data-toast]');
  if (!(toast instanceof HTMLElement)) {
    return;
  }
  toast.textContent = message;
  toast.classList.add('is-visible');
  window.setTimeout(() => toast.classList.remove('is-visible'), 2600);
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
