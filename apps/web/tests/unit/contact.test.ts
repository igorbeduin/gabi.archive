import { type ContactInfo, localizeDocument } from '@gabi/catalog';
import { describe, expect, it } from 'vitest';
import { contactLinks } from '../../src/lib/contact';
import { UI } from '../../src/lib/i18n';

/** #540: os links da `/contato` a partir dos campos `contact` do `site.json`. */
describe('contactLinks', () => {
  const contact = {
    email: 'gabi@example.com',
    instagram: 'https://instagram.com/PLACEHOLDER_pessoal',
    studioInstagram: 'https://www.instagram.com/PLACEHOLDER_estudio/',
    archiveInstagram: 'https://www.instagram.com/PLACEHOLDER_archive/',
    sites: [
      { label: 'Site', url: 'https://example.com/PLACEHOLDER_site' },
      { label: 'Loja', url: 'https://example.com/PLACEHOLDER_loja' },
    ],
  };
  const empty = { email: '', instagram: '', studioInstagram: '', archiveInstagram: '', sites: [] };

  it('monta os três Instagrams (pessoal, archive, estúdio), os sites e por último o e-mail', () => {
    expect(contactLinks(contact, UI.pt.contactPage)).toEqual([
      {
        key: 'instagram',
        label: 'Instagram',
        href: 'https://instagram.com/PLACEHOLDER_pessoal',
        external: true,
      },
      {
        key: 'archiveInstagram',
        label: 'Instagram do archive',
        href: 'https://www.instagram.com/PLACEHOLDER_archive/',
        external: true,
      },
      {
        key: 'studioInstagram',
        label: 'Instagram do estúdio',
        href: 'https://www.instagram.com/PLACEHOLDER_estudio/',
        external: true,
      },
      { key: 'site', label: 'Site', href: 'https://example.com/PLACEHOLDER_site', external: true },
      { key: 'site', label: 'Loja', href: 'https://example.com/PLACEHOLDER_loja', external: true },
      { key: 'email', label: 'Email', href: 'mailto:gabi@example.com', external: false },
    ]);
  });

  it('usa os rótulos do idioma da página; o rótulo do site é um nome e não se traduz', () => {
    expect(contactLinks(contact, UI.en.contactPage).map((link) => link.label)).toEqual([
      'Instagram',
      'Archive Instagram',
      'Studio Instagram',
      'Site',
      'Loja',
      'Email',
    ]);
  });

  // Cada campo sozinho: preenchido vira exatamente um link, com o endereço dele; o resto, vazio,
  // não vira nenhum.
  for (const [field, key, href] of [
    ['instagram', 'instagram', contact.instagram],
    ['archiveInstagram', 'archiveInstagram', contact.archiveInstagram],
    ['studioInstagram', 'studioInstagram', contact.studioInstagram],
    ['email', 'email', 'mailto:gabi@example.com'],
  ] as const) {
    it(`só \`${field}\` preenchido vira um link só`, () => {
      const links = contactLinks({ ...empty, [field]: contact[field] }, UI.pt.contactPage);
      expect(links.map((link) => ({ key: link.key, href: link.href }))).toEqual([{ key, href }]);
    });
  }

  it('cada site de `sites` vira um link', () => {
    const links = contactLinks({ ...empty, sites: contact.sites }, UI.pt.contactPage);
    expect(links.map((link) => link.href)).toEqual(contact.sites.map((site) => site.url));
  });

  it('sem nenhum campo preenchido, ou sem o bloco (`site.json` antigo), não há link', () => {
    expect(contactLinks(empty, UI.pt.contactPage)).toEqual([]);
    expect(contactLinks(undefined, UI.pt.contactPage)).toEqual([]);
  });

  // A forma dos dados do R2 em 18/11/2026 (#540), com placeholders: archive vazio (#420), sem sites.
  it('com e-mail, Instagram pessoal e do estúdio dá três links, sem nada do archive', () => {
    const current = {
      ...empty,
      email: 'gabi@example.com',
      instagram: 'https://www.instagram.com/PLACEHOLDER_pessoal/',
      studioInstagram: 'https://www.instagram.com/PLACEHOLDER_estudio/',
    };
    for (const [locale, studio] of [
      ['pt', 'Instagram do estúdio'],
      ['en', 'Studio Instagram'],
    ] as const) {
      expect(
        contactLinks(current, UI[locale].contactPage).map((link) => [link.label, link.href])
      ).toEqual([
        ['Instagram', 'https://www.instagram.com/PLACEHOLDER_pessoal/'],
        [studio, 'https://www.instagram.com/PLACEHOLDER_estudio/'],
        ['Email', 'mailto:gabi@example.com'],
      ]);
    }
  });

  /**
   * #714: o rótulo de cada Instagram e do e-mail vem do admin, em PT e EN, lido como a página o lê
   * (`localizeDocument` no idioma dela). Vazio, ausente ou só espaços: o padrão do idioma.
   */
  describe('rótulos do admin (#714)', () => {
    const labeled: ContactInfo = {
      ...contact,
      sites: [],
      // Só PT: o EN cai no PT (ADR 013), como num @ que não se traduz.
      instagramLabel: { pt: '@s2gabi' },
      // PT e EN.
      studioInstagramLabel: { pt: 'Estúdio', en: 'Studio' },
      // Vazio nos dois idiomas: o padrão.
      archiveInstagramLabel: { pt: '', en: '  ' },
      // Só EN: o PT usa o padrão.
      emailLabel: { pt: '', en: 'Mail' },
    };
    const labels = (doc: ContactInfo, locale: 'pt' | 'en') =>
      contactLinks(localizeDocument(doc, locale), UI[locale].contactPage).map((link) => [
        link.key,
        link.label,
      ]);

    it('em PT, o rótulo do admin; vazio, o padrão do PT', () => {
      expect(labels(labeled, 'pt')).toEqual([
        ['instagram', '@s2gabi'],
        ['archiveInstagram', 'Instagram do archive'],
        ['studioInstagram', 'Estúdio'],
        ['email', 'Email'],
      ]);
    });

    it('em EN, o rótulo EN; EN vazio cai no PT do admin e, sem ele, no padrão do EN', () => {
      expect(labels(labeled, 'en')).toEqual([
        ['instagram', '@s2gabi'],
        ['archiveInstagram', 'Archive Instagram'],
        ['studioInstagram', 'Studio'],
        ['email', 'Mail'],
      ]);
    });

    it('o rótulo antigo, só texto, vale nos dois idiomas; o link continua o do campo', () => {
      const plain: ContactInfo = { ...empty, email: contact.email, emailLabel: 'Escreva' };
      for (const locale of ['pt', 'en'] as const) {
        expect(
          contactLinks(localizeDocument(plain, locale), UI[locale].contactPage).map((link) => [
            link.label,
            link.href,
          ])
        ).toEqual([['Escreva', 'mailto:gabi@example.com']]);
      }
    });

    it('rótulo sem o link não vira link', () => {
      expect(labels({ ...empty, instagramLabel: '@s2gabi', emailLabel: 'Mail' }, 'pt')).toEqual([]);
    });
  });
});
