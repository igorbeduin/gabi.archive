import { readFileSync } from 'node:fs';
import { parseSiteConfig, type SiteConfig } from '@gabi/catalog';
import { describe, expect, it } from 'vitest';
import {
  saveErrorMessage,
  setLocalizedField,
  storedLines,
  textToLines,
  withoutBlankItems,
} from '../../src/lib/site-board';

function fixture(): SiteConfig {
  return parseSiteConfig(
    JSON.parse(
      readFileSync(new URL('../../../../packages/catalog/db/site.json', import.meta.url), 'utf8')
    )
  );
}

describe('withoutBlankItems (#130)', () => {
  it('drops list items left empty in both locales, keeps EN-only ones', () => {
    expect(withoutBlankItems(['A', '', { pt: ' ' }, { pt: '', en: 'b' }, { pt: 'C' }])).toEqual([
      'A',
      { pt: '', en: 'b' },
      { pt: 'C' },
    ]);
  });
});

describe('manifesto lines', () => {
  it('reads each locale without falling back and splits the textarea', () => {
    expect(storedLines(['a', 'b'], 'pt')).toBe('a\nb');
    expect(storedLines(['a', 'b'], 'en')).toBe('');
    expect(storedLines({ pt: ['a'], en: ['x', 'y'] }, 'en')).toBe('x\ny');
    expect(textToLines('one  \n\n two\n')).toEqual(['one', ' two']);
  });
});

describe('setLocalizedField', () => {
  it('writes EN beside PT and keeps the other locale', () => {
    const config = fixture();
    setLocalizedField(config, 'about.footer.location', 'en', 'Brasília, Brazil');
    expect(config.about.footer.location).toEqual({
      pt: 'Brasília, Brasil',
      en: 'Brasília, Brazil',
    });
    setLocalizedField(config, 'about.footer.location', 'pt', 'Lisboa, Portugal');
    expect(config.about.footer.location).toEqual({
      pt: 'Lisboa, Portugal',
      en: 'Brasília, Brazil',
    });
    setLocalizedField(config, 'about.manifesto.0.lines', 'en', ['My work', 'mixes']);
    expect(config.about.manifesto[0]?.lines).toEqual({
      pt: ['Meu trabalho é um mix de', 'processos digitais e analógicos.'],
      en: ['My work', 'mixes'],
    });
    expect(() => parseSiteConfig(config)).not.toThrow();
  });

  it('stores null when both locales of a trajectory role are empty', () => {
    const config = fixture();
    setLocalizedField(config, 'about.trajectory.0.role', 'pt', '');
    expect(config.about.trajectory[0]?.role).toBeNull();
    setLocalizedField(config, 'about.trajectory.1.role', 'en', 'Freelance');
    expect(config.about.trajectory[1]?.role).toEqual({ pt: '', en: 'Freelance' });
  });

  it('names the required field left empty', () => {
    const config = fixture();
    setLocalizedField(config, 'site.description', 'pt', '');
    let error: unknown;
    try {
      parseSiteConfig(config);
    } catch (err) {
      error = err;
    }
    expect(saveErrorMessage(error)).toBe('Preencha o PT de “Descrição”.');
  });
});
