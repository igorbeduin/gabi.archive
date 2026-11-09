import { readFileSync } from 'node:fs';
import { parseSiteConfig, type SiteConfig } from '@gabi/catalog';
import { describe, expect, it } from 'vitest';
import {
  applyContactAction,
  configToSave,
  saveErrorMessage,
  setContactField,
  setLocalizedField,
  storedLines,
  textToLines,
  withoutBlankItems,
  withoutBlankSites,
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

describe('contato (#266)', () => {
  it('cria o bloco num site.json de antes da caixa e grava os campos sem espaço nas pontas', () => {
    const { contact: _contact, ...rest } = fixture();
    const config: SiteConfig = rest;
    setContactField(config, 'email', ' gabi@example.com ');
    expect(config.contact).toEqual({
      email: 'gabi@example.com',
      instagram: '',
      studioInstagram: '',
      archiveInstagram: '',
      sites: [],
    });
    expect(parseSiteConfig(config).contact?.email).toBe('gabi@example.com');
  });

  it('edita um site existente e ignora caminho desconhecido', () => {
    const config = fixture();
    setContactField(config, 'sites.0.url', 'https://example.com/outro');
    setContactField(config, 'sites.5.url', 'https://example.com/nada');
    setContactField(config, 'phone', '123');
    expect(config.contact?.sites).toEqual([{ label: 'Site', url: 'https://example.com/outro' }]);
    expect(config.contact).not.toHaveProperty('phone');
  });

  it('adiciona e remove sites; o save tira a linha vazia e mantém o resto', () => {
    const config = fixture();
    expect(applyContactAction(config, 'add-site', Number.NaN)).toBe('sites.1.label');
    expect(config.contact?.sites).toHaveLength(2);
    expect(configToSave(config, '2026-11-06').contact?.sites).toHaveLength(1);
    expect(applyContactAction(config, 'remove-site', 0)).toBeNull();
    expect(config.contact?.sites).toEqual([{ label: '', url: '' }]);
    expect(applyContactAction(config, 'save', 0)).toBe(false);
  });

  it('tira do save a linha de site deixada vazia', () => {
    const contact = fixture().contact;
    if (!contact) {
      throw new Error('fixture sem contato');
    }
    contact.sites.push({ label: '', url: ' ' });
    expect(withoutBlankSites(contact).sites).toHaveLength(1);
  });

  it('explica o link inválido do contato em vez de pedir o PT', () => {
    const config = fixture();
    setContactField(config, 'instagram', 'javascript:alert(1)');
    let error: unknown;
    try {
      parseSiteConfig(config);
    } catch (err) {
      error = err;
    }
    expect(saveErrorMessage(error)).toBe(
      'Confira “Instagram pessoal” (https://instagram.com/…) no contato.'
    );

    const withSite = fixture();
    setContactField(withSite, 'sites.0.url', 'http://example.com');
    try {
      parseSiteConfig(withSite);
    } catch (err) {
      error = err;
    }
    expect(saveErrorMessage(error)).toBe('Confira o link (https://…) do site 1 do contato.');
  });

  it('grava e valida o Instagram do archive (#288)', () => {
    const config = fixture();
    setContactField(config, 'archiveInstagram', ' https://www.instagram.com/s2gab.archive/ ');
    expect(parseSiteConfig(config).contact?.archiveInstagram).toBe(
      'https://www.instagram.com/s2gab.archive/'
    );
    setContactField(config, 'archiveInstagram', '');
    expect(parseSiteConfig(config).contact?.archiveInstagram).toBe('');

    setContactField(config, 'archiveInstagram', 'javascript:alert(1)');
    let error: unknown;
    try {
      parseSiteConfig(config);
    } catch (err) {
      error = err;
    }
    expect(saveErrorMessage(error)).toBe(
      'Confira “Instagram do archive” (https://instagram.com/…) no contato.'
    );
  });
});
