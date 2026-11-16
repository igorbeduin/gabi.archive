import { describe, expect, it } from 'vitest';
import { EN_FALLBACK_HINT, localizedInputs, storedText, toggleInSet } from '../../src/lib/board-ui';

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
