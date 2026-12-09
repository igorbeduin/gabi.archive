import { readFileSync } from 'node:fs';
import {
  ABOUT_CLIENTS_MAX,
  CONTACT_LINKS_MAX,
  CONTACT_SITE_LABEL_MAX,
  DEFAULT_SITE_COLORS,
  parseSiteConfig,
  type SiteConfig,
} from '@gabi/catalog';
import { describe, expect, it } from 'vitest';
import {
  aboutWhiteWarning,
  applyContactAction,
  CLIENTS_LIMIT_MESSAGE,
  CONTACTS_LIMIT_MESSAGE,
  configToSave,
  contactCount,
  contactLabelLimitMessage,
  emptyContact,
  saveErrorMessage,
  sectionCard,
  setContactField,
  setLocalizedField,
  setSiteColor,
  siteChangeCount,
  siteChangeKeys,
  siteColorBlocker,
  siteColorOf,
  siteFormMarkup,
  siteLabelLength,
  siteLabelLimitMessage,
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
      ['colors', 'Cores do menu'],
      ['sparkles', 'Brilhinhos'],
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

describe('limites do contato (#630)', () => {
  /**
   * O fixture com `count` sites e só os Instagrams de `instagrams` (o fixture tem os três): com o
   * e-mail, `instagrams.length + 1 + count` contatos.
   */
  function withSites(
    count: number,
    label = 'Site',
    instagrams: string[] = ['instagram']
  ): SiteConfig {
    const config = fixture();
    for (const field of ['instagram', 'archiveInstagram', 'studioInstagram']) {
      if (!instagrams.includes(field)) {
        setContactField(config, field, '');
      }
    }
    if (config.contact) {
      config.contact.sites = Array.from({ length: count }, (_, i) => ({
        label,
        url: `https://example.com/site_${i + 1}`,
      }));
    }
    return config;
  }
  // Um Instagram e o e-mail: os sites que enchem o limite.
  const filled = CONTACT_LINKS_MAX - 2;
  const two = ['instagram', 'archiveInstagram'];
  // Dois Instagrams e o e-mail: os sites que enchem o mesmo limite (#714).
  const filledTwo = CONTACT_LINKS_MAX - 3;

  it('conta os Instagrams e o e-mail preenchidos e cada linha de site', () => {
    expect(contactCount(fixture().contact ?? emptyContact())).toBe(5);
    const config = withSites(2, 'Site', ['instagram', 'studioInstagram', 'archiveInstagram']);
    setContactField(config, 'studioInstagram', '');
    setContactField(config, 'email', ' ');
    config.contact?.sites.push({ label: '', url: '' });
    expect(contactCount(config.contact ?? emptyContact())).toBe(5);
  });

  it(`no máximo ${CONTACT_LINKS_MAX} contatos (#714): o limite é o mesmo com qualquer quantidade de Instagrams`, () => {
    expect(CONTACT_LINKS_MAX).toBe(7);
    expect(CONTACTS_LIMIT_MESSAGE).toBe(
      'No máximo 7 contatos, somando Instagrams, sites e e-mail: mais que isso não cabe na página Contato.'
    );
  });

  it('desliga o "Adicionar site" e mostra o aviso só com os contatos no limite', () => {
    const below = siteFormMarkup(withSites(filled - 1));
    expect(below).toContain('data-action="add-site">Adicionar site</button>');
    expect(below).not.toContain('data-contacts-limit');

    const full = siteFormMarkup(withSites(filled));
    expect(full).toContain(
      'data-action="add-site" disabled aria-describedby="site-contacts-limit">Adicionar site</button><p class="edit-form__hint" id="site-contacts-limit" data-contacts-limit>'
    );
    expect(full).toContain(CONTACTS_LIMIT_MESSAGE);

    // Sem o Instagram, cabe mais um site.
    const freed = withSites(filled);
    setContactField(freed, 'instagram', '');
    expect(siteFormMarkup(freed)).not.toContain('data-contacts-limit');
  });

  it('com dois Instagrams o "Adicionar site" desliga no mesmo limite, com o mesmo aviso (#714)', () => {
    expect(siteFormMarkup(withSites(filledTwo - 1, 'Site', two))).not.toContain(
      'data-contacts-limit'
    );
    const full = siteFormMarkup(withSites(filledTwo, 'Site', two));
    expect(full).toContain(
      'data-action="add-site" disabled aria-describedby="site-contacts-limit"'
    );
    expect(full).toContain(CONTACTS_LIMIT_MESSAGE);
    const config = withSites(filledTwo, 'Site', two);
    expect(applyContactAction(config, 'add-site', Number.NaN)).toBe(false);
  });

  it('o "Adicionar site" não adiciona com os contatos no limite', () => {
    const config = withSites(filled);
    expect(applyContactAction(config, 'add-site', Number.NaN)).toBe(false);
    expect(config.contact?.sites).toHaveLength(filled);
    setContactField(config, 'email', '');
    expect(applyContactAction(config, 'add-site', Number.NaN)).toBe(`sites.${filled}.label`);
  });

  it('recusa o save acima do limite de contatos, sem contar a linha vazia', () => {
    expect(CONTACTS_LIMIT_MESSAGE).toContain(`${CONTACT_LINKS_MAX} contatos`);
    expect(siteSaveBlocker(withSites(filled))).toBeNull();
    expect(siteSaveBlocker(withSites(filled + 1))).toBe(CONTACTS_LIMIT_MESSAGE);
    const blank = withSites(filled);
    blank.contact?.sites.push({ label: ' ', url: '' });
    expect(siteSaveBlocker(blank)).toBeNull();
  });

  it('com mais de um Instagram recusa o save acima do mesmo limite (#714)', () => {
    expect(siteSaveBlocker(withSites(filledTwo, 'Site', two))).toBeNull();
    expect(siteSaveBlocker(withSites(filledTwo + 1, 'Site', two))).toBe(CONTACTS_LIMIT_MESSAGE);
    // O mesmo total com um Instagram só também é o limite.
    expect(siteSaveBlocker(withSites(filledTwo + 1))).toBeNull();
    expect(siteSaveBlocker(withSites(filledTwo + 2))).toBe(CONTACTS_LIMIT_MESSAGE);
  });

  it('conta e grava o rótulo em NFC: "Portfólio" com acento composto conta 9 caracteres, não 10', () => {
    const nfd = 'Portfo\u0301lio';
    expect([...nfd]).toHaveLength(10);
    expect(siteLabelLength(nfd)).toBe(9);
    const config = withSites(1);
    setContactField(config, 'sites.0.label', ` ${nfd} `);
    expect(config.contact?.sites[0]?.label).toBe('Portfólio');
    expect(siteSaveBlocker(withSites(1, nfd))).toBeNull();
    expect(siteFormMarkup(withSites(1, nfd))).not.toContain('data-site-label-limit');
  });

  it('avisa no campo e recusa o save com rótulo de site acima do limite de caracteres', () => {
    const atLimit = 'a'.repeat(CONTACT_SITE_LABEL_MAX);
    expect(siteSaveBlocker(withSites(2, atLimit))).toBeNull();
    // Acento composto conta como o site conta: um caractere por ponto de código.
    expect(siteSaveBlocker(withSites(2, ` ${'ç'.repeat(CONTACT_SITE_LABEL_MAX)} `))).toBeNull();
    expect(siteFormMarkup(withSites(2, atLimit))).not.toContain('data-site-label-limit');

    const config = withSites(2);
    config.contact?.sites.unshift({ label: '', url: '' });
    setContactField(config, 'sites.2.label', `${atLimit}b`);
    expect(siteSaveBlocker(config)).toBe(siteLabelLimitMessage(2));
    expect(siteLabelLimitMessage(2)).toContain(
      `site 3 passa de ${CONTACT_SITE_LABEL_MAX} caracteres`
    );
    const html = siteFormMarkup(config);
    expect(html).toContain(
      'data-contact-field="sites.2.label" value="' +
        `${atLimit}b" aria-invalid="true" aria-describedby="site-label-limit-2" />`
    );
    expect(html).toContain('id="site-label-limit-2" data-site-label-limit="2"');
    expect(html).not.toContain('data-site-label-limit="1"');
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
  // Com cores (#748) e brilhinhos (#770), para o texto hostil chegar também aos cartões "Cores do
  // menu" e "Brilhinhos" (o hex digitado que a tela mostra de volta).
  return swap({
    ...fixture(),
    colors: { about: '#a8d8ea', colagensTray: '#4a7fd0' },
    sparkles: {
      colors: ['#ffc6f7'],
      gradient: false,
      radius: 3,
      mix: true,
      mixEvery: 4,
      mixScale: 2.5,
    },
  }) as SiteConfig;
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
      'colors',
      'sparkles',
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

describe('rótulos dos Instagrams e do e-mail (#714)', () => {
  const FIELDS = ['email', 'instagram', 'archiveInstagram', 'studioInstagram'] as const;

  it('mostra embaixo de cada link o rótulo em PT e EN, vazio quando o site.json não o tem', () => {
    const html = siteFormMarkup(fixture());
    for (const field of FIELDS) {
      expect(html).toContain(`data-field="contact.${field}Label" value=""`);
      expect(html).toContain(`data-field="contact.${field}Label-en" value=""`);
      // Depois do campo do link e antes do próximo.
      expect(html.indexOf(`data-field="contact.${field}Label"`)).toBeGreaterThan(
        html.indexOf(`data-contact-field="${field}"`)
      );
    }
    expect(html).toContain('Instagram do estúdio: rótulo');
    expect(html).toContain('Rótulo vazio usa o nome padrão da página.');
  });

  it('mostra o rótulo gravado em cada idioma, sem cair no PT', () => {
    const config = fixture();
    if (config.contact) {
      config.contact.instagramLabel = '@s2gabi';
      config.contact.emailLabel = { pt: 'Escreva', en: 'Mail' };
    }
    const html = siteFormMarkup(config);
    expect(html).toContain('data-field="contact.instagramLabel" value="@s2gabi"');
    expect(html).toContain('data-field="contact.instagramLabel-en" value=""');
    expect(html).toContain('data-field="contact.emailLabel" value="Escreva"');
    expect(html).toContain('data-field="contact.emailLabel-en" value="Mail"');
  });

  it('grava PT e EN sem apagar o outro idioma, e o documento salvo passa no schema', () => {
    const config = fixture();
    setLocalizedField(config, 'contact.studioInstagramLabel', 'pt', 'Estúdio');
    setLocalizedField(config, 'contact.studioInstagramLabel', 'en', 'Studio');
    setLocalizedField(config, 'contact.emailLabel', 'en', 'Mail');
    const saved = parseSiteConfig(configToSave(config, '2026-12-03'));
    expect(saved.contact?.studioInstagramLabel).toEqual({ pt: 'Estúdio', en: 'Studio' });
    expect(saved.contact?.emailLabel).toEqual({ pt: '', en: 'Mail' });
    expect(saved.contact).not.toHaveProperty('instagramLabel');
  });

  it('cada rótulo mudado conta uma alteração; o mesmo texto em outro formato, nenhuma', () => {
    const config = fixture();
    const before = siteChangeKeys(config);
    setLocalizedField(config, 'contact.instagramLabel', 'pt', '@s2gabi');
    setLocalizedField(config, 'contact.emailLabel', 'en', 'Mail');
    expect(siteChangeCount(before, config)).toBe(2);
    setLocalizedField(config, 'contact.instagramLabel', 'pt', '');
    setLocalizedField(config, 'contact.emailLabel', 'en', '');
    expect(siteChangeCount(before, config)).toBe(0);
    if (config.contact) {
      config.contact.archiveInstagramLabel = { pt: '' };
    }
    expect(siteChangeCount(before, config)).toBe(0);
  });

  it(`recusa o save com rótulo acima de ${CONTACT_SITE_LABEL_MAX} caracteres, em PT ou EN`, () => {
    for (const locale of ['pt', 'en'] as const) {
      const config = fixture();
      setLocalizedField(
        config,
        'contact.studioInstagramLabel',
        locale,
        'a'.repeat(CONTACT_SITE_LABEL_MAX)
      );
      expect(siteSaveBlocker(config)).toBeNull();
      setLocalizedField(
        config,
        'contact.studioInstagramLabel',
        locale,
        'a'.repeat(CONTACT_SITE_LABEL_MAX + 1)
      );
      expect(siteSaveBlocker(config)).toBe(
        contactLabelLimitMessage('contact.studioInstagramLabel')
      );
    }
    expect(contactLabelLimitMessage('contact.studioInstagramLabel')).toBe(
      `O rótulo de “Instagram do estúdio” passa de ${CONTACT_SITE_LABEL_MAX} caracteres: mais que isso não cabe na página Contato.`
    );
  });

  it('o limite é 14 (#779): "@s2studio_____" passa e 15 caracteres não, em PT, EN e no site', () => {
    expect(CONTACT_SITE_LABEL_MAX).toBe(14);
    const config = fixture();
    // O @ real do Instagram do estúdio, com 5 sublinhados, e o pessoal (12, com dois "b").
    setLocalizedField(config, 'contact.studioInstagramLabel', 'pt', '@s2studio_____');
    setLocalizedField(config, 'contact.studioInstagramLabel', 'en', '@s2studio_____');
    setLocalizedField(config, 'contact.instagramLabel', 'pt', '@s2gabbriela');
    setContactField(config, 'sites.0.label', 'W'.repeat(14));
    expect(siteSaveBlocker(config)).toBeNull();
    setLocalizedField(config, 'contact.studioInstagramLabel', 'en', '@s2studio______');
    expect(siteSaveBlocker(config)).toBe(contactLabelLimitMessage('contact.studioInstagramLabel'));
    expect(contactLabelLimitMessage('contact.studioInstagramLabel')).toContain(
      'passa de 14 caracteres'
    );
    setLocalizedField(config, 'contact.studioInstagramLabel', 'en', '');
    setContactField(config, 'sites.0.label', 'a'.repeat(15));
    expect(siteSaveBlocker(config)).toBe(siteLabelLimitMessage(0));
    expect(siteLabelLimitMessage(0)).toContain('passa de 14 caracteres');
  });

  it('conta o rótulo como o site: sem as pontas e com o acento composto como um caractere', () => {
    // No limite: 14 caracteres em NFC, 15 pontos de código em NFD (recusado sem a normalização).
    const nfd = 'Portfo\u0301lio Gabi';
    expect([...nfd]).toHaveLength(CONTACT_SITE_LABEL_MAX + 1);
    expect(siteLabelLength(nfd)).toBe(CONTACT_SITE_LABEL_MAX);
    const config = fixture();
    setLocalizedField(config, 'contact.emailLabel', 'pt', `  ${nfd}  `);
    expect(siteSaveBlocker(config)).toBeNull();
    // Um caractere a mais passa do limite.
    setLocalizedField(config, 'contact.emailLabel', 'pt', `  ${nfd}!  `);
    expect(siteSaveBlocker(config)).toBe(contactLabelLimitMessage('contact.emailLabel'));
  });

  it('escapa o rótulo hostil nos dois idiomas', () => {
    const config = fixture();
    if (config.contact) {
      config.contact.emailLabel = { pt: HOSTILE, en: HOSTILE };
    }
    const html = siteFormMarkup(config);
    expectNoRawHostile(html);
    expect(html).toContain(`data-field="contact.emailLabel" value="${HOSTILE_ESCAPED}"`);
    expect(html).toContain(`data-field="contact.emailLabel-en" value="${HOSTILE_ESCAPED}"`);
  });
});

describe('cores do menu (#748)', () => {
  it('sem cores no documento, cada item mostra a paleta da #702 e a bandeja a cor do About', () => {
    const config = fixture();
    for (const [key, color] of Object.entries(DEFAULT_SITE_COLORS)) {
      expect(siteColorOf(config, key as keyof typeof DEFAULT_SITE_COLORS)).toBe(color);
    }
    expect(siteColorOf(config, 'colagensTray')).toBe(DEFAULT_SITE_COLORS.about);
    const html = siteFormMarkup(config);
    // A amostra: o rótulo em preto sobre a cor, e o seletor já na cor em vigor.
    expect(html).toContain(
      'data-site-color-sample="branding" style="background-color: #ae90ba; color: #1a1a1a">Branding</span>'
    );
    expect(html).toContain('<input type="color" data-site-color="branding" value="#ae90ba" />');
    expect(html).toContain('Padrão da paleta: #ae90ba. Contraste de 6,21:1 com a letra preta.');
    // "Usar o padrão" desligado: não há cor no documento.
    expect(html).toMatch(/data-action="color-default" data-color="branding" disabled/);
  });

  it('grava a cor em minúsculas, volta ao padrão com o campo vazio e guarda o hex inválido', () => {
    const config = fixture();
    setSiteColor(config, 'about', 'A8D8EA');
    expect(config.colors).toEqual({ about: '#a8d8ea' });
    setSiteColor(config, 'colagensTray', '#4A7FD0');
    expect(siteColorOf(config, 'colagensTray')).toBe('#4a7fd0');
    setSiteColor(config, 'about', '  ');
    expect(config.colors).toEqual({ colagensTray: '#4a7fd0' });
    // O hex inválido fica como foi digitado, para o save ser recusado com o aviso.
    setSiteColor(config, 'archive', '#12');
    expect(config.colors?.archive).toBe('#12');
    expect(siteColorOf(config, 'archive')).toBe(DEFAULT_SITE_COLORS.archive);
  });

  it('o save salva e lê de volta as cores; sem nenhuma, o campo sai do documento', () => {
    const config = fixture();
    setSiteColor(config, 'about', '#a8d8ea');
    setSiteColor(config, 'colagensTray', '#4a7fd0');
    const saved = configToSave(config, '2026-12-06');
    expect(parseSiteConfig(JSON.parse(JSON.stringify(saved))).colors).toEqual({
      about: '#a8d8ea',
      colagensTray: '#4a7fd0',
    });
    setSiteColor(config, 'about', '');
    setSiteColor(config, 'colagensTray', '');
    expect(configToSave(config, '2026-12-06')).not.toHaveProperty('colors');
  });

  it('conta cada cor mudada como uma alteração', () => {
    const saved = fixture();
    const current = structuredClone(saved);
    setSiteColor(current, 'about', '#a8d8ea');
    setSiteColor(current, 'colagensTray', '#4a7fd0');
    expect(siteChangeCount(siteChangeKeys(saved), current)).toBe(2);
    // A cor padrão escrita à mão também conta: o documento passa a fixá-la.
    setSiteColor(current, 'about', '');
    setSiteColor(current, 'colagensTray', '');
    expect(siteChangeCount(siteChangeKeys(saved), current)).toBe(0);
  });

  it('recusa o save com contraste abaixo de 4,5:1 num item, mas não na bandeja', () => {
    const config = fixture();
    setSiteColor(config, 'branding', '#6e6e6e');
    const message =
      'A cor de “Branding” (#6e6e6e) tem contraste de 3,41:1 com a letra preta; o mínimo é 4,5:1. Escolha uma cor mais clara.';
    expect(siteColorBlocker(config)).toBe(message);
    expect(siteSaveBlocker(config)).toBe(message);
    expect(siteFormMarkup(config)).toContain(message);
    setSiteColor(config, 'branding', '#ae90ba');
    setSiteColor(config, 'colagensTray', '#1a1a1a');
    expect(siteSaveBlocker(config)).toBeNull();
  });

  it('avisa, sem impedir o save, quando o About fica claro demais para a flor branca', () => {
    // O rosa padrão (1,27:1 contra o #f2f2f2) não avisa; um quase branco (1,07:1) avisa.
    expect(aboutWhiteWarning('#ffc6f7')).toBe('');
    const config = fixture();
    setSiteColor(config, 'about', '#fafafa');
    expect(siteFormMarkup(config)).toContain(
      'Aviso: com 1,07:1 contra o branco do site, a flor branca e o halo branco do menu da flor quase somem na página Sobre.'
    );
    expect(siteSaveBlocker(config)).toBeNull();
  });

  it('recusa o save com hex fora do formato, inclusive na bandeja', () => {
    const config = fixture();
    setSiteColor(config, 'colagensTray', 'azul');
    expect(siteSaveBlocker(config)).toBe(
      'A cor de “Bandejas do /colagens” precisa ser um hex de 6 algarismos, como #1a2b3c.'
    );
  });

  it('a bandeja oferece a cor em vigor de cada item do menu, e marca a que ela usa', () => {
    const config = fixture();
    setSiteColor(config, 'archive', '#f5e6a8');
    const html = siteFormMarkup(config);
    const palette = html.slice(html.indexOf('site-colors__palette'));
    for (const [key, color] of Object.entries({ ...DEFAULT_SITE_COLORS, archive: '#f5e6a8' })) {
      expect(palette).toContain(
        `data-action="tray-from" data-color="${key}" style="background-color: ${color}" aria-pressed="${key === 'about'}"`
      );
    }
  });

  it('só hex validado entra no `style`; o texto do documento sai escapado no campo', () => {
    const config = fixture();
    config.colors = { about: '#ffc6f7;background:url(x)' };
    const html = siteFormMarkup(config);
    expect(html).not.toContain('style="background-color: #ffc6f7;background');
    expect(html).toContain('style="background-color: #ffc6f7; color: #1a1a1a"');
    expect(html).toContain('value="#ffc6f7;background:url(x)"');
    expect(html).toContain('aria-invalid="true"');
  });
});
