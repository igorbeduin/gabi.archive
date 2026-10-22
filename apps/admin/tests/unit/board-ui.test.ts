import { describe, expect, it } from 'vitest';
import {
  bulkDeleteLabel,
  clearSelection,
  EN_FALLBACK_HINT,
  localizedInputs,
  selectVisible,
  storedText,
  toggleInSet,
} from '../../src/lib/board-ui';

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

describe('selectVisible', () => {
  it('adds visible ids without dropping a hidden selection', () => {
    const selected = new Set<string>(['hidden']);

    selectVisible(selected, ['ph-01', 'ph-02']);

    expect(selected.has('hidden')).toBe(true);
    expect(selected.has('ph-01')).toBe(true);
    expect(selected.has('ph-02')).toBe(true);
  });

  it('is a no-op when the visible list is empty', () => {
    const selected = new Set<string>(['kept']);

    selectVisible(selected, []);

    expect([...selected]).toEqual(['kept']);
  });

  it('does not add ids that are not in the visible list', () => {
    const selected = new Set<string>();

    selectVisible(selected, ['langart']);

    expect(selected.has('langart')).toBe(true);
    expect(selected.has('catarine-camargo')).toBe(false);
  });
});

describe('clearSelection', () => {
  it('empties the set in place', () => {
    const selected = new Set<string>(['a', 'b']);

    expect(clearSelection(selected)).toBe(selected);
    expect(selected.size).toBe(0);
  });
});

describe('bulkDeleteLabel', () => {
  it('uses singular for one item and plural otherwise', () => {
    expect(bulkDeleteLabel(0)).toBe('Apagar 0 itens');
    expect(bulkDeleteLabel(1)).toBe('Apagar 1 item');
    expect(bulkDeleteLabel(2)).toBe('Apagar 2 itens');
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
