import { readFileSync } from 'node:fs';
import { ABOUT_CLIENTS_MAX, parseSiteConfig, type SiteConfig } from '@gabi/catalog';
import { describe, expect, it } from 'vitest';
import {
  applyContactAction,
  CLIENTS_LIMIT_MESSAGE,
  configToSave,
  saveErrorMessage,
  sectionCard,
  setContactField,
  setLocalizedField,
  siteChangeCount,
  siteChangeKeys,
  siteFormMarkup,
  siteSaveBlocker,
  storedLines,
  textToLines,
  withoutBlankItems,
  withoutBlankSites,
} from '../../src/lib/site-board';
import { expectNoRawHostile, HOSTILE, HOSTILE_ESCAPED } from './hostile-html';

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
  it('cria o bloco num site.json de antes do contato e grava os campos sem espaço nas pontas', () => {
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

describe('cartões por seção (#414)', () => {
  it('monta um cartão por seção, na ordem, com a explicação onde ajuda', () => {
    const html = siteFormMarkup(fixture());
    const sections = [...html.matchAll(/data-section="([a-z]+)">\s*<h2>([^<]+)<\/h2>/g)].map(
      (match) => [match[1], match[2]]
    );
    expect(sections).toEqual([
      ['manifesto', 'Manifesto'],
      ['trajectory', 'Trajetória'],
      ['lists', 'Clientes e branding'],
      ['footer', 'Rodapé'],
      ['contact', 'Contato'],
      ['seo', 'SEO'],
    ]);
    expect(html).toContain('Cada linha do campo vira uma linha na página Sobre.');
    expect(html).toContain('Aparece no Google e quando o link é compartilhado.');
  });

  it('põe os clientes numa grade, cada um com o X de tirar, e "Adicionar cliente" no fim', () => {
    const config = fixture();
    const html = siteFormMarkup(config);
    const clients = html.slice(
      html.indexOf('<h3>Clientes</h3>'),
      html.indexOf('<h3>Branding</h3>')
    );
    expect(clients).toMatch(/^<h3>Clientes<\/h3>\s*<div class="site-form__list">/);
    expect(clients.match(/data-list-item="about.clients"/g)).toHaveLength(
      config.about.clients.length
    );
    expect(clients).toContain(
      'class="board__btn board__btn--icon" data-action="remove-item" data-list="about.clients" data-index="0" aria-label="Tirar cliente 1"><svg'
    );
    expect(clients).toMatch(
      /data-action="add-item" data-list="about.clients">Adicionar cliente<\/button>$/
    );
  });

  it('mostra cada cargo com Onde, Período e Função, em PT e EN', () => {
    const html = siteFormMarkup(fixture());
    const job = html.slice(html.indexOf('data-job="0"'), html.indexOf('data-job="1"'));
    const labels = [...job.matchAll(/<span>([^<]+) <span class="edit-form__locale">(PT|EN)/g)].map(
      (match) => `${match[1]} ${match[2]}`
    );
    expect(labels).toEqual([
      'Onde PT',
      'Onde EN',
      'Período PT',
      'Período EN',
      'Função PT',
      'Função EN',
    ]);
  });
});

describe('limite de clientes (#596)', () => {
  function withClients(count: number): SiteConfig {
    const config = fixture();
    config.about.clients = Array.from({ length: count }, (_, i) => `Cliente ${i + 1}, Brasil`);
    return config;
  }

  it('desliga o "Adicionar cliente" e mostra o aviso só com a lista cheia', () => {
    const below = siteFormMarkup(withClients(ABOUT_CLIENTS_MAX - 1));
    expect(below).toContain('data-list="about.clients">Adicionar cliente</button>');
    expect(below).not.toContain('data-clients-limit');

    const full = siteFormMarkup(withClients(ABOUT_CLIENTS_MAX));
    expect(full).toContain(
      'data-list="about.clients" disabled aria-describedby="site-clients-limit">Adicionar cliente</button><p class="edit-form__hint" id="site-clients-limit" data-clients-limit>'
    );
    expect(full).toContain(CLIENTS_LIMIT_MESSAGE);
    // O branding não tem limite.
    expect(full).toContain('data-list="about.branding">Adicionar branding</button>');
  });

  it('recusa o save acima do limite com a mesma mensagem, sem contar a linha vazia', () => {
    expect(CLIENTS_LIMIT_MESSAGE).toContain(`${ABOUT_CLIENTS_MAX} clientes`);
    expect(siteSaveBlocker(withClients(ABOUT_CLIENTS_MAX))).toBeNull();
    expect(siteSaveBlocker(withClients(ABOUT_CLIENTS_MAX + 1))).toBe(CLIENTS_LIMIT_MESSAGE);
    const blank = withClients(ABOUT_CLIENTS_MAX);
    blank.about.clients.push('');
    expect(siteSaveBlocker(blank)).toBeNull();
  });
});

describe('siteChangeCount (#414)', () => {
  it('conta zero no documento carregado e um por campo mudado', () => {
    const saved = fixture();
    const current = structuredClone(saved);
    expect(siteChangeCount(siteChangeKeys(saved), current)).toBe(0);
    setLocalizedField(current, 'about.footer.location', 'en', 'Brasília, Brazil');
    setLocalizedField(current, 'site.description', 'pt', 'Outra descrição');
    setContactField(current, 'email', 'outra@example.com');
    expect(siteChangeCount(siteChangeKeys(saved), current)).toBe(3);
    // Voltar ao texto do R2 deixa de contar.
    setLocalizedField(current, 'about.footer.location', 'en', '');
    expect(siteChangeCount(siteChangeKeys(saved), current)).toBe(2);
  });

  it('conta um por item de lista que entrou, saiu ou mudou, sem contar a linha vazia', () => {
    const saved = fixture();
    const current = structuredClone(saved);
    setLocalizedField(current, 'about.clients.0', 'pt', 'Cliente editado, Brasil');
    current.about.clients.push('Cliente novo, Brasil');
    current.about.clients.push('');
    expect(siteChangeCount(siteChangeKeys(saved), current)).toBe(2);
    // Tirar o primeiro de branding conta um, não um por item que andou de posição.
    current.about.branding.splice(0, 1);
    expect(siteChangeCount(siteChangeKeys(saved), current)).toBe(3);
    current.about.trajectory.push({ title: 'Estúdio Novo', period: '2026', role: null });
    applyContactAction(current, 'add-site', Number.NaN);
    expect(siteChangeCount(siteChangeKeys(saved), current)).toBe(4);
  });

  it('não conta como mudança o mesmo texto em outro formato (string ou { pt })', () => {
    const saved = fixture();
    const current = structuredClone(saved);
    setLocalizedField(current, 'about.footer.role', 'en', 'Designer');
    setLocalizedField(current, 'about.footer.role', 'en', '');
    expect(siteChangeCount(siteChangeKeys(saved), current)).toBe(0);
  });

  it('conta a troca de texto entre dois itens da lista, que não muda o conjunto (#467)', () => {
    const saved = fixture();
    const current = structuredClone(saved);
    const [first, second] = saved.about.clients;
    // A vira B e B vira A, como a Gabi faria editando os dois campos.
    setLocalizedField(current, 'about.clients.0', 'pt', String(second));
    setLocalizedField(current, 'about.clients.1', 'pt', String(first));
    expect(siteChangeCount(siteChangeKeys(saved), current)).toBe(2);
    // Desfazer a troca volta a zero; tirar um item não conta os que só andaram com ele.
    current.about.clients = structuredClone(saved.about.clients);
    expect(siteChangeCount(siteChangeKeys(saved), current)).toBe(0);
    current.about.clients.splice(0, 1);
    expect(siteChangeCount(siteChangeKeys(saved), current)).toBe(1);
  });
});

/** Todo texto do `site.json` trocado pelo `HOSTILE`, menos os `kind` (a forma do documento). */
function hostileConfig(): SiteConfig {
  const swap = (value: unknown, key = ''): unknown => {
    if (typeof value === 'string') {
      return key === 'kind' ? value : HOSTILE;
    }
    if (Array.isArray(value)) {
      return value.map((item) => swap(item));
    }
    if (value && typeof value === 'object') {
      return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, swap(v, k)]));
    }
    return value;
  };
  return swap(fixture()) as SiteConfig;
}

describe('Sobre e contato com site.json hostil (#458)', () => {
  const html = siteFormMarkup(hostileConfig());

  it('nada do texto hostil sai cru, e nada é escapado duas vezes', () => {
    expectNoRawHostile(html);
  });

  it('cada seção mostra o texto hostil escapado', () => {
    const sections = html.split('<section ').slice(1);
    expect(sections.map((section) => section.match(/data-section="([a-z]+)"/)?.[1])).toEqual([
      'manifesto',
      'trajectory',
      'lists',
      'footer',
      'contact',
      'seo',
    ]);
    for (const section of sections) {
      expect(section).toContain(HOSTILE_ESCAPED);
    }
  });

  it('escapa nos campos de texto, nas textareas e nos campos de contato', () => {
    expect(html).toContain(`data-field="about.manifesto.0.lines">${HOSTILE_ESCAPED}`);
    expect(html).toContain(`data-field="about.trajectory.0.title" value="${HOSTILE_ESCAPED}"`);
    expect(html).toContain(`data-field="about.clients.0" value="${HOSTILE_ESCAPED}"`);
    expect(html).toContain(`data-field="about.footer.role" value="${HOSTILE_ESCAPED}"`);
    expect(html).toContain(`data-contact-field="email" value="${HOSTILE_ESCAPED}"`);
    expect(html).toContain(`data-contact-field="sites.0.label" value="${HOSTILE_ESCAPED}"`);
    expect(html).toContain(`data-contact-field="sites.0.url" value="${HOSTILE_ESCAPED}"`);
    expect(html).toContain(`data-field="site.description" value="${HOSTILE_ESCAPED}"`);
  });

  it('o cartão escapa nome, título e explicação (sectionCard)', () => {
    const card = sectionCard(HOSTILE, HOSTILE, HOSTILE, '<p>corpo</p>');
    expectNoRawHostile(card);
    expect(card).toContain(`data-section="${HOSTILE_ESCAPED}"`);
    expect(card).toContain(`<h2>${HOSTILE_ESCAPED}</h2>`);
    expect(card).toContain(`<p class="edit-form__hint">${HOSTILE_ESCAPED}</p>`);
    expect(card).toContain('<p>corpo</p>');
  });
});
