import { describe, expect, it } from 'vitest';
import {
  ABOUT_CLIENTS_MAX,
  DB_DOCUMENT,
  DB_PREFIX,
  dbObjectKey,
  isCatalogName,
  isSafeR2ObjectKey,
  normalizeLocalized,
  parseDatabaseIndex,
  parseSiteConfig,
  SITE_LOCALIZED_PATHS,
  SiteConfigSchema,
} from '../src/index';

const index = {
  version: 1,
  kind: 'gabi-archive-db',
  generatedAt: '2026-09-04T00:00:00.000Z',
  config: { path: 'site.json' },
  catalogs: {
    archive: { path: 'archive.manifest.json', count: 2 },
    branding: { path: 'branding.manifest.json', count: 1 },
    trabalhos: { path: 'trabalhos.manifest.json', count: 0 },
  },
  projects: [{ slug: 'langart', category: 'branding', path: 'showcase/langart.json' }],
};

const config = {
  version: 1,
  kind: 'site-config',
  site: {
    name: 'gabi.archive',
    titleTemplate: '%s | gabi.archive',
    description: 'Portfólio',
    locale: 'pt_BR',
    author: { name: 'Gabi', jobTitle: 'Designer' },
    ogImage: '/images/og-default.jpg',
  },
  about: {
    manifesto: [{ kind: 'paragraph', lines: ['linha'] }],
    clients: ['Cliente'],
    branding: ['Marca'],
    trajectory: [{ title: 'FSB', period: '2021-agora', role: null }],
    footer: { location: 'Brasília, Brasil', role: 'Designer' },
  },
};

describe('parseDatabaseIndex', () => {
  it('accepts a well formed index', () => {
    expect(parseDatabaseIndex(index).projects).toHaveLength(1);
  });

  it('rejects a duplicated project slug', () => {
    expect(() =>
      parseDatabaseIndex({
        ...index,
        projects: [...index.projects, ...index.projects],
      })
    ).toThrow(/duplicate project slug/);
  });

  it('rejects a foreign document', () => {
    expect(() => parseDatabaseIndex({ ...index, kind: 'something-else' })).toThrow();
  });
});

describe('parseSiteConfig', () => {
  it('accepts the shipped shape', () => {
    expect(parseSiteConfig(config).site.name).toBe('gabi.archive');
  });

  it('rejects a configuration without SEO defaults', () => {
    const { site, ...rest } = config;
    expect(() => parseSiteConfig(rest)).toThrow();
    expect(() => parseSiteConfig({ ...config, site: { ...site, titleTemplate: '' } })).toThrow();
  });

  it(`aceita até ${ABOUT_CLIENTS_MAX} clientes e recusa ${ABOUT_CLIENTS_MAX + 1} (#625)`, () => {
    const withClients = (count: number) => ({
      ...config,
      about: {
        ...config.about,
        clients: Array.from({ length: count }, (_, i) => `Cliente ${i + 1}`),
      },
    });
    expect(parseSiteConfig(withClients(ABOUT_CLIENTS_MAX)).about.clients).toHaveLength(
      ABOUT_CLIENTS_MAX
    );
    const result = SiteConfigSchema.safeParse(withClients(ABOUT_CLIENTS_MAX + 1));
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((issue) => [issue.path.join('.'), issue.code])).toEqual([
      ['about.clients', 'too_big'],
    ]);
  });

  describe('contact (#266)', () => {
    const contact = {
      email: 'gabi@example.com',
      instagram: 'https://instagram.com/PLACEHOLDER_pessoal',
      studioInstagram: '',
      archiveInstagram: 'https://www.instagram.com/PLACEHOLDER_archive/',
      sites: [{ label: 'Site', url: 'https://example.com/PLACEHOLDER_site' }],
    };

    it('é opcional: o site.json de antes da caixa continua válido', () => {
      expect(parseSiteConfig(config).contact).toBeUndefined();
      expect(parseSiteConfig({ ...config, contact }).contact).toEqual(contact);
    });

    it('lê o contato de antes do Instagram do archive com o campo vazio (#288)', () => {
      const { archiveInstagram: _archive, ...before } = contact;
      expect(parseSiteConfig({ ...config, contact: before }).contact).toEqual({
        ...before,
        archiveInstagram: '',
      });
      expect(
        parseSiteConfig({ ...config, contact: { ...contact, archiveInstagram: '' } }).contact
          ?.archiveInstagram
      ).toBe('');
    });

    it.each([
      ['javascript:', { instagram: 'javascript:alert(1)' }],
      ['http sem s', { studioInstagram: 'http://instagram.com/gabi' }],
      ['javascript: no archive', { archiveInstagram: 'javascript:alert(1)' }],
      ['archive fora do Instagram', { archiveInstagram: 'https://example.com/s2gab.archive' }],
      ['data:', { sites: [{ label: 'x', url: 'data:text/html,<b>' }] }],
      ['site sem rótulo', { sites: [{ label: ' ', url: 'https://example.com' }] }],
      ['e-mail com parâmetro', { email: 'gabi@example.com?bcc=x@y.z' }],
      ['e-mail sem domínio', { email: 'gabi@' }],
      ['e-mail com destinatário escondido', { email: 'a@b.co,evil%40x.y' }],
      ['e-mail com âncora', { email: 'gabi@example.com#x' }],
      ['Instagram fora do Instagram', { instagram: 'https://example.com/gabi' }],
      ['link com usuário e porta', { instagram: 'https://x@instagram.com:8443/gabi' }],
    ])('recusa link fora do https ou e-mail inválido: %s', (_case, patch) => {
      expect(() => parseSiteConfig({ ...config, contact: { ...contact, ...patch } })).toThrow();
    });

    describe('rótulos dos Instagrams e do e-mail (#714)', () => {
      const labels = {
        instagramLabel: '@s2gabi',
        archiveInstagramLabel: { pt: '' },
        studioInstagramLabel: { pt: 'Estúdio', en: 'Studio' },
        emailLabel: { pt: '', en: 'Mail' },
      };

      it('lê os rótulos em PT e EN (ADR 013): texto antigo, { pt } e { pt, en }', () => {
        expect(parseSiteConfig({ ...config, contact: { ...contact, ...labels } }).contact).toEqual({
          ...contact,
          ...labels,
        });
      });

      it('são opcionais: o contato de antes deles continua válido e igual, sem rótulo', () => {
        const parsed = parseSiteConfig({ ...config, contact }).contact;
        expect(parsed).toStrictEqual(contact);
        for (const key of Object.keys(labels)) {
          expect(parsed).not.toHaveProperty(key);
        }
      });

      it('o limite de caracteres fica no admin, não no schema (um site.json inválido derruba o site, #475)', () => {
        const long = 'a'.repeat(40);
        expect(
          parseSiteConfig({
            ...config,
            contact: { ...contact, emailLabel: { pt: long, en: long } },
          }).contact?.emailLabel
        ).toEqual({ pt: long, en: long });
      });

      it.each([
        ['número', { instagramLabel: 1 }],
        ['lista', { emailLabel: ['Mail'] }],
        ['idioma fora de pt/en', { studioInstagramLabel: { pt: 'a', fr: 'b' } }],
        ['sem pt', { archiveInstagramLabel: { en: 'Archive' } }],
        ['HTML como objeto', { emailLabel: { pt: { html: '<b>' } } }],
      ])('recusa rótulo fora do formato: %s', (_case, patch) => {
        expect(() => parseSiteConfig({ ...config, contact: { ...contact, ...patch } })).toThrow();
      });

      it('são campos traduzíveis do site.json: a migração os passa para { pt } e ignora os ausentes', () => {
        const { document, converted } = normalizeLocalized(
          { contact: { ...contact, instagramLabel: '@s2gabi' } },
          SITE_LOCALIZED_PATHS
        );
        expect(converted).toBe(1);
        expect(document.contact).toEqual({ ...contact, instagramLabel: { pt: '@s2gabi' } });
      });
    });
  });
});

describe('document paths', () => {
  it('keeps every document under the catalogs prefix', () => {
    expect(dbObjectKey(DB_DOCUMENT.index)).toBe(`${DB_PREFIX}/db.json`);
    expect(dbObjectKey(DB_DOCUMENT.catalog('archive'))).toBe(`${DB_PREFIX}/archive.manifest.json`);
    expect(dbObjectKey(DB_DOCUMENT.showcase('langart'))).toBe(`${DB_PREFIX}/showcase/langart.json`);
  });

  it('accepts only writable prefixes', () => {
    expect(isSafeR2ObjectKey(dbObjectKey(DB_DOCUMENT.site))).toBe(true);
    expect(isSafeR2ObjectKey('hover/langart.jpg')).toBe(true);
    expect(isSafeR2ObjectKey('secrets/token.txt')).toBe(false);
    expect(isSafeR2ObjectKey('catalogs/../secrets')).toBe(false);
  });

  it('knows the catalog names', () => {
    expect(isCatalogName('branding')).toBe(true);
    expect(isCatalogName('colagens')).toBe(true);
  });
});
