import { isLocalizedObject, type Locale, type LocalizedText } from '@gabi/catalog';

/**
 * Toast de save. O site lê o banco a cada requisição (ADR 011), então o save
 * já está no ar; os arquivos removidos ou trocados saem do bucket logo depois
 * (#60, `lib/media-janitor.ts`).
 */
export const SAVED_TOAST = 'Salvo no R2. O site já mostra a versão nova.';

/** Toast quando o save entrou mas parte dos arquivos antigos ficou no bucket. */
export function leftoverMediaToast(failed: readonly string[]): string {
  const shown = failed.slice(0, 3).join(', ');
  const more = failed.length > 3 ? ` e mais ${failed.length - 3}` : '';
  return `Salvo no R2, mas ${failed.length} arquivo(s) antigo(s) não saíram do bucket (${shown}${more}). Salve de novo para tentar.`;
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Placeholder do campo EN vazio: o site mostra o português (ADR 013). */
export const EN_FALLBACK_HINT = 'usa o PT';

/**
 * O texto gravado em `locale`, sem cair no PT como o `localize`: o campo EN
 * do admin mostra o que está no banco, e vazio quando ainda não há tradução.
 */
export function storedText(value: LocalizedText | undefined, locale: Locale): string {
  if (value === undefined) {
    return '';
  }
  if (!isLocalizedObject(value)) {
    return locale === 'pt' ? value : '';
  }
  return (locale === 'pt' ? value.pt : value.en) ?? '';
}

/**
 * Um campo traduzível do inspector: PT em `data-field="<field>"` e EN ao lado
 * em `data-field="<field>-en"` (#72).
 */
export function localizedInputs(field: string, label: string, value: LocalizedText): string {
  return `<div class="inspector__locales">
        <label class="inspector__label"><span>${escapeHtml(label)} <span class="inspector__locale">PT</span></span>
          <input type="text" data-field="${escapeHtml(field)}" value="${escapeHtml(storedText(value, 'pt'))}" />
        </label>
        <label class="inspector__label"><span>${escapeHtml(label)} <span class="inspector__locale">EN</span></span>
          <input type="text" data-field="${escapeHtml(field)}-en" value="${escapeHtml(storedText(value, 'en'))}" placeholder="${EN_FALLBACK_HINT}" />
        </label>
      </div>`;
}

/**
 * Como `localizedInputs`, com textarea: uma linha do texto por linha (#130).
 * O campo EN fica em `data-field="<field>-en"`.
 */
export function localizedTextareas(
  field: string,
  label: string,
  pt: string,
  en: string,
  rows = 4
): string {
  const area = (name: string, locale: string, value: string, placeholder = '') =>
    `<label class="inspector__label"><span>${escapeHtml(label)} <span class="inspector__locale">${locale}</span></span>
          <textarea rows="${rows}" data-field="${escapeHtml(name)}"${placeholder ? ` placeholder="${placeholder}"` : ''}>${escapeHtml(value)}</textarea>
        </label>`;
  return `<div class="inspector__locales">
        ${area(field, 'PT', pt)}
        ${area(`${field}-en`, 'EN', en, EN_FALLBACK_HINT)}
      </div>`;
}

const toastTimers = new WeakMap<HTMLElement, number>();

/** `durationMs` maior para avisos que a pessoa precisa ler (ex.: o que falhou no save). */
export function showToast(root: HTMLElement, message: string, durationMs = 2600): void {
  const toast = root.querySelector('[data-toast]');
  if (!(toast instanceof HTMLElement)) {
    return;
  }
  // Toast em popover (quadros com modal, #379): sobe para a camada de cima, acima do modal aberto.
  if (toast.hasAttribute('popover') && typeof toast.showPopover === 'function') {
    if (toast.matches(':popover-open')) {
      toast.hidePopover();
    }
    toast.showPopover();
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
  return moveItem(order, order.indexOf(id), dir);
}

/** Troca o item `index` com o vizinho; fora dos limites, devolve a mesma lista. */
export function moveItem<T>(list: T[], index: number, dir: -1 | 1): T[] {
  const nextIndex = index + dir;
  if (
    !Number.isInteger(index) ||
    index < 0 ||
    index >= list.length ||
    nextIndex < 0 ||
    nextIndex >= list.length
  ) {
    return list;
  }
  const next = list.slice();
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
