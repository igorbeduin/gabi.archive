/**
 * TextComposition runtime — copy + typography HUD, persist by id.
 * Reusable; Home hint is the first consumer (`id="hint"`).
 */

import {
  COLLAGE_FONT_WEIGHTS,
  COLLAGE_TEXT_SIZES,
  type CollageFontWeight,
  type CollageTextSize,
} from '@ui/CollageEditable/collage-editable-config';
import {
  HOME_COLLAGE_STORAGE_KEY,
  mergeAndWriteHomeTexts,
  readHomeCollagePersist,
  replaceLegacyDefaultText,
  TEXT_COMPOSITION_FONT_FAMILIES,
  TEXT_COMPOSITION_HINT_DEFAULT,
  TEXT_COMPOSITION_MAX_CHARS,
  type TextCompositionFontFamily,
  type TextCompositionRecord,
} from '@ui/CollageEditable/collage-home-persist';

const boundCleanups = new WeakMap<HTMLElement, () => void>();
const TEXT_PERSIST_DEBOUNCE_MS = 200;

function isTextSize(value: string): value is CollageTextSize {
  return (COLLAGE_TEXT_SIZES as readonly string[]).includes(value);
}

function isFontWeight(value: string): value is CollageFontWeight {
  return (COLLAGE_FONT_WEIGHTS as readonly string[]).includes(value);
}

function isFontFamily(value: string): value is TextCompositionFontFamily {
  return (TEXT_COMPOSITION_FONT_FAMILIES as readonly string[]).includes(value);
}

function markupDefault(el: HTMLElement): TextCompositionRecord {
  const id = el.dataset.textComposition ?? 'text';
  const paragraph = el.querySelector<HTMLElement>('[data-text-composition-body]');
  const text = (paragraph?.textContent ?? '').slice(0, TEXT_COMPOSITION_MAX_CHARS);
  const textSizeRaw = el.dataset.textSize ?? '';
  const fontWeightRaw = el.dataset.fontWeight ?? '';
  const fontFamilyRaw = el.dataset.fontFamily ?? '';
  return {
    id,
    text,
    textSize: isTextSize(textSizeRaw) ? textSizeRaw : TEXT_COMPOSITION_HINT_DEFAULT.textSize,
    fontWeight: isFontWeight(fontWeightRaw)
      ? fontWeightRaw
      : TEXT_COMPOSITION_HINT_DEFAULT.fontWeight,
    fontFamily: isFontFamily(fontFamilyRaw)
      ? fontFamilyRaw
      : TEXT_COMPOSITION_HINT_DEFAULT.fontFamily,
    italic: el.dataset.italic === 'true',
  };
}

export function readTextComposition(el: HTMLElement): TextCompositionRecord | null {
  const id = el.dataset.textComposition;
  if (!id) {
    return null;
  }
  return markupDefault(el);
}

export function applyTextComposition(el: HTMLElement, record: TextCompositionRecord): void {
  el.dataset.textSize = record.textSize;
  el.dataset.fontWeight = record.fontWeight;
  el.dataset.fontFamily = record.fontFamily;
  el.dataset.italic = String(record.italic);

  const paragraph = el.querySelector<HTMLElement>('[data-text-composition-body]');
  if (paragraph) {
    paragraph.textContent = record.text;
  }

  const textarea = el.querySelector<HTMLTextAreaElement>('[data-text-composition-text]');
  const sizeSelect = el.querySelector<HTMLSelectElement>('[data-text-composition-size]');
  const weightSelect = el.querySelector<HTMLSelectElement>('[data-text-composition-weight]');
  const familySelect = el.querySelector<HTMLSelectElement>('[data-text-composition-family]');
  const italicInput = el.querySelector<HTMLInputElement>('[data-text-composition-italic]');
  if (textarea) {
    textarea.value = record.text;
  }
  if (sizeSelect) {
    sizeSelect.value = record.textSize;
  }
  if (weightSelect) {
    weightSelect.value = record.fontWeight;
  }
  if (familySelect) {
    familySelect.value = record.fontFamily;
  }
  if (italicInput) {
    italicInput.checked = record.italic;
  }
}

function persistText(el: HTMLElement): void {
  const record = readTextComposition(el);
  if (!record) {
    return;
  }
  mergeAndWriteHomeTexts(HOME_COLLAGE_STORAGE_KEY, [record]);
}

function bindTextComposition(el: HTMLElement): void {
  if (el.dataset.textCompositionBound === 'true') {
    return;
  }
  el.dataset.textCompositionBound = 'true';

  const ac = new AbortController();
  const { signal } = ac;
  const textarea = el.querySelector<HTMLTextAreaElement>('[data-text-composition-text]');
  const sizeSelect = el.querySelector<HTMLSelectElement>('[data-text-composition-size]');
  const weightSelect = el.querySelector<HTMLSelectElement>('[data-text-composition-weight]');
  const familySelect = el.querySelector<HTMLSelectElement>('[data-text-composition-family]');
  const italicInput = el.querySelector<HTMLInputElement>('[data-text-composition-italic]');

  let persistTimer = 0;
  const persistSoon = () => {
    window.clearTimeout(persistTimer);
    persistTimer = window.setTimeout(() => persistText(el), TEXT_PERSIST_DEBOUNCE_MS);
  };

  const commit = (soon: boolean) => {
    const current = readTextComposition(el);
    if (!current) {
      return;
    }
    if (textarea) {
      current.text = textarea.value.slice(0, TEXT_COMPOSITION_MAX_CHARS);
    }
    if (sizeSelect && isTextSize(sizeSelect.value)) {
      current.textSize = sizeSelect.value;
    }
    if (weightSelect && isFontWeight(weightSelect.value)) {
      current.fontWeight = weightSelect.value;
    }
    if (familySelect && isFontFamily(familySelect.value)) {
      current.fontFamily = familySelect.value;
    }
    if (italicInput) {
      current.italic = italicInput.checked;
    }
    applyTextComposition(el, current);
    if (soon) {
      persistSoon();
    } else {
      window.clearTimeout(persistTimer);
      persistText(el);
    }
  };

  textarea?.addEventListener('input', () => commit(true), { signal });
  sizeSelect?.addEventListener('change', () => commit(false), { signal });
  weightSelect?.addEventListener('change', () => commit(false), { signal });
  familySelect?.addEventListener('change', () => commit(false), { signal });
  italicInput?.addEventListener('change', () => commit(false), { signal });

  boundCleanups.set(el, () => {
    ac.abort();
    window.clearTimeout(persistTimer);
    delete el.dataset.textCompositionBound;
  });
}

export function loadTextCompositions(
  root: ParentNode = document,
  key: string = HOME_COLLAGE_STORAGE_KEY
): boolean {
  const nodes = [...root.querySelectorAll<HTMLElement>('[data-text-composition]')];
  if (nodes.length === 0) {
    return false;
  }
  const stored = readHomeCollagePersist(key);
  for (const el of nodes) {
    const id = el.dataset.textComposition;
    if (!id) {
      continue;
    }
    const markup = markupDefault(el);
    const saved = stored?.texts?.[id];
    applyTextComposition(el, saved ? replaceLegacyDefaultText(saved, markup.text) : markup);
  }
  return true;
}

export function initTextCompositions(root: ParentNode = document): () => void {
  const nodes = [...root.querySelectorAll<HTMLElement>('[data-text-composition]')];
  loadTextCompositions(root);
  for (const el of nodes) {
    bindTextComposition(el);
  }
  return () => {
    for (const el of nodes) {
      boundCleanups.get(el)?.();
      boundCleanups.delete(el);
    }
  };
}
