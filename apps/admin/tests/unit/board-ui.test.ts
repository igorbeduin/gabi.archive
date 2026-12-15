import { describe, expect, it } from 'vitest';
import {
  copiedHexMessage,
  copyHexButton,
  copyHexFailedMessage,
  countMarkup,
  EN_FALLBACK_HINT,
  escapeHtml,
  localizedInputs,
  storedText,
  toggleInSet,
} from '../../src/lib/board-ui';
import { HOSTILE, HOSTILE_ESCAPED } from './hostile-html';

describe('escapeHtml (invariante 5, #458)', () => {
  it('escapa os cinco caracteres, inclusive a aspa simples', () => {
    expect(escapeHtml(`&<>"'`)).toBe('&amp;&lt;&gt;&quot;&#39;');
    expect(escapeHtml(HOSTILE)).toBe(HOSTILE_ESCAPED);
    expect(escapeHtml('Cartaz da Gabi')).toBe('Cartaz da Gabi');
  });

  it('um atributo entre aspas simples também segura o texto do banco', () => {
    const html = `<span title='${escapeHtml("x' onmouseover='alert(1)")}'></span>`;
    expect(html).toBe(`<span title='x&#39; onmouseover=&#39;alert(1)'></span>`);
  });
});

describe('contador de caracteres (#417, #474)', () => {
  it('"N / limite", ligado ao campo pelo id', () => {
    expect(countMarkup('text-body-2-count', 3, 3000)).toBe(
      '<span class="dialog-form__count" id="text-body-2-count">3 / 3000</span>'
    );
  });
});

describe('toggleInSet', () => {
  it('adds a missing id and removes it on the next toggle', () => {
    const selected = new Set<string>(['kept']);

    expect(toggleInSet(selected, 'ph-01')).toBe(selected);
    expect(selected.has('ph-01')).toBe(true);
    expect(selected.has('kept')).toBe(true);

    toggleInSet(selected, 'ph-01');
    expect(selected.has('ph-01')).toBe(false);
    expect([...selected]).toEqual(['kept']);
  });
});

describe('storedText', () => {
  it('reads the stored text of each locale without falling back to PT', () => {
    expect(storedText('Cartaz', 'pt')).toBe('Cartaz');
    expect(storedText('Cartaz', 'en')).toBe('');
    expect(storedText({ pt: 'Cartaz' }, 'en')).toBe('');
    expect(storedText({ pt: 'Cartaz', en: 'Poster' }, 'en')).toBe('Poster');
    expect(storedText({ pt: 'Cartaz', en: 'Poster' }, 'pt')).toBe('Cartaz');
    expect(storedText(undefined, 'pt')).toBe('');
  });
});

describe('localizedInputs', () => {
  it('renders PT and EN side by side, the empty EN hinting the PT fallback', () => {
    const html = localizedInputs('title', 'Título', { pt: 'Cartaz "A"' });

    expect(html).toContain('data-field="title" value="Cartaz &quot;A&quot;"');
    expect(html).toContain(`data-field="title-en" value="" placeholder="${EN_FALLBACK_HINT}"`);
  });
});

describe('copiar o hex de uma cor (#849)', () => {
  it('o botão leva o hex e o nome acessível começa com o texto visível, escapado', () => {
    expect(copyHexButton('#e1a8d6', 'de “About me”')).toBe(
      '<button type="button" class="board__btn" data-action="copy-hex" data-hex="#e1a8d6" aria-label="Copiar o hex de “About me”">Copiar</button>'
    );
    expect(copyHexButton('#e1a8d6', HOSTILE)).toContain(
      `aria-label="Copiar o hex ${HOSTILE_ESCAPED}"`
    );
  });

  it('o aviso diz o hex copiado, ou o mostra quando não deu para copiar', () => {
    expect(copiedHexMessage('#e1a8d6')).toBe('Copiado: #e1a8d6');
    expect(copyHexFailedMessage('#e1a8d6')).toBe('Não deu para copiar. O hex é #e1a8d6.');
  });
});
