import { afterEach, describe, expect, it } from 'vitest';
import {
  HOME_COLLAGE_STORAGE_KEY,
  TEXT_COMPOSITION_DEFAULT_HINT_TEXT,
  type TextCompositionRecord,
} from '../../src/components/ui/CollageEditable/collage-home-persist';
import {
  applyTextComposition,
  initTextCompositions,
  readTextComposition,
} from '../../src/components/ui/TextComposition/text-composition';

function mountComposition(record: TextCompositionRecord) {
  const root = document.createElement('div');
  root.id = 'home-container';
  root.dataset.debugActive = 'true';

  const el = document.createElement('div');
  el.className = 'text-composition';
  el.dataset.textComposition = record.id;
  el.dataset.textSize = record.textSize;
  el.dataset.fontWeight = record.fontWeight;
  el.dataset.fontFamily = record.fontFamily;
  el.dataset.italic = String(record.italic);

  const paragraph = document.createElement('p');
  paragraph.dataset.textCompositionBody = '';
  paragraph.textContent = record.text;

  const textarea = document.createElement('textarea');
  textarea.dataset.textCompositionText = '';
  textarea.value = record.text;

  const familySelect = document.createElement('select');
  familySelect.dataset.textCompositionFamily = '';
  for (const value of ['body', 'display', 'pixel']) {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = value;
    familySelect.appendChild(option);
  }
  familySelect.value = record.fontFamily;

  const sizeSelect = document.createElement('select');
  sizeSelect.dataset.textCompositionSize = '';
  for (const value of ['xs', 'sm', 'base', 'lg', 'xl']) {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = value;
    sizeSelect.appendChild(option);
  }
  sizeSelect.value = record.textSize;

  const weightSelect = document.createElement('select');
  weightSelect.dataset.textCompositionWeight = '';
  for (const value of ['regular', 'bold']) {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = value;
    weightSelect.appendChild(option);
  }
  weightSelect.value = record.fontWeight;

  const italicInput = document.createElement('input');
  italicInput.type = 'checkbox';
  italicInput.dataset.textCompositionItalic = '';
  italicInput.checked = record.italic;

  el.append(paragraph, textarea, familySelect, sizeSelect, weightSelect, italicInput);
  root.appendChild(el);
  document.body.appendChild(root);
  return { root, el, paragraph, textarea, familySelect, sizeSelect, weightSelect, italicInput };
}

const hintDefault: TextCompositionRecord = {
  id: 'hint',
  text: TEXT_COMPOSITION_DEFAULT_HINT_TEXT,
  textSize: 'xs',
  fontWeight: 'regular',
  fontFamily: 'body',
  italic: false,
};

const navLabelDefault: TextCompositionRecord = {
  id: 'navLabel',
  text: 'Arquivo',
  textSize: 'sm',
  fontWeight: 'regular',
  fontFamily: 'body',
  italic: false,
};

describe('TextComposition', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    localStorage.clear();
  });

  it('applies copy and typography tokens onto the DOM', () => {
    const { el, paragraph, textarea, familySelect, sizeSelect, weightSelect, italicInput } =
      mountComposition(hintDefault);

    applyTextComposition(el, {
      id: 'hint',
      text: 'Olá',
      textSize: 'xl',
      fontWeight: 'bold',
      fontFamily: 'pixel',
      italic: true,
    });

    expect(el.dataset.textSize).toBe('xl');
    expect(el.dataset.fontWeight).toBe('bold');
    expect(el.dataset.fontFamily).toBe('pixel');
    expect(el.dataset.italic).toBe('true');
    expect(paragraph.textContent).toBe('Olá');
    expect(textarea.value).toBe('Olá');
    expect(familySelect.value).toBe('pixel');
    expect(sizeSelect.value).toBe('xl');
    expect(weightSelect.value).toBe('bold');
    expect(italicInput.checked).toBe(true);
    expect(readTextComposition(el)).toMatchObject({
      id: 'hint',
      text: 'Olá',
      textSize: 'xl',
      fontFamily: 'pixel',
      italic: true,
    });
  });

  it('loads and saves each id independently', () => {
    const hint = mountComposition(hintDefault);
    const nav = mountComposition(navLabelDefault);
    hint.root.appendChild(nav.el);

    localStorage.setItem(
      HOME_COLLAGE_STORAGE_KEY,
      JSON.stringify({
        v: 1,
        items: {},
        texts: {
          hint: {
            id: 'hint',
            text: 'from storage',
            textSize: 'lg',
            fontWeight: 'bold',
            fontFamily: 'display',
            italic: true,
          },
        },
      })
    );

    initTextCompositions(hint.root);

    expect(hint.paragraph.textContent).toBe('from storage');
    expect(hint.el.dataset.fontFamily).toBe('display');
    expect(nav.paragraph.textContent).toBe('Arquivo');
    expect(nav.el.dataset.textSize).toBe('sm');

    nav.textarea.value = 'Nav updated';
    nav.sizeSelect.value = 'xl';
    nav.familySelect.value = 'pixel';
    nav.textarea.dispatchEvent(new Event('input', { bubbles: true }));
    nav.sizeSelect.dispatchEvent(new Event('change', { bubbles: true }));

    const stored = JSON.parse(localStorage.getItem(HOME_COLLAGE_STORAGE_KEY) ?? '{}');
    expect(stored.texts.hint.text).toBe('from storage');
    expect(stored.texts.navLabel).toMatchObject({
      id: 'navLabel',
      text: 'Nav updated',
      textSize: 'xl',
      fontFamily: 'pixel',
    });
  });

  // #347: arranjo salvo antes da troca dos sinais (PT e EN) mostra a dica nova,
  // com a tipografia que o visitante salvou.
  it.each([
    [
      '(° ｡ * Fique à vontade para explorar todas as sessões * ｡ °)',
      TEXT_COMPOSITION_DEFAULT_HINT_TEXT,
    ],
    [
      '(° ｡ * Feel free to explore every section * ｡ °)',
      '(˚｡* Feel free to explore every section ˚｡*)',
    ],
  ])('replaces the saved legacy default %s with the page copy', (legacy, current) => {
    const hint = mountComposition({ ...hintDefault, text: current });
    localStorage.setItem(
      HOME_COLLAGE_STORAGE_KEY,
      JSON.stringify({
        v: 1,
        items: {},
        texts: { hint: { ...hintDefault, text: legacy, textSize: 'lg', fontWeight: 'bold' } },
      })
    );

    initTextCompositions(hint.root);

    expect(hint.paragraph.textContent).toBe(current);
    expect(hint.textarea.value).toBe(current);
    expect(hint.el.dataset.textSize).toBe('lg');
    expect(hint.el.dataset.fontWeight).toBe('bold');
  });

  it('shows the Figma signs in the default hint (#347)', () => {
    expect(TEXT_COMPOSITION_DEFAULT_HINT_TEXT).toBe(
      '(˚｡* Fique à vontade para explorar todas as sessões ˚｡*)'
    );
  });
});
