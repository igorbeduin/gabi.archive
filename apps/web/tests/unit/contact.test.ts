import { describe, expect, it } from 'vitest';
import { contactLinks } from '../../src/lib/contact';
import { UI } from '../../src/lib/i18n';

/** #266: as linhas da caixa de contato flutuante a partir do `site.json`. */
describe('contactLinks', () => {
  const contact = {
    email: 'gabi@example.com',
    instagram: 'https://instagram.com/PLACEHOLDER_pessoal',
    studioInstagram: 'https://www.instagram.com/PLACEHOLDER_estudio/',
    archiveInstagram: 'https://www.instagram.com/PLACEHOLDER_archive/',
    sites: [{ label: 'Site', url: 'https://example.com/PLACEHOLDER_site' }],
  };

  it('monta e-mail, os três Instagrams (pessoal, archive, estúdio) e os sites, nessa ordem', () => {
    expect(contactLinks(contact, UI.pt.contact)).toEqual([
      {
        label: 'E-mail',
        href: 'mailto:gabi@example.com',
        text: 'gabi@example.com',
        external: false,
      },
      {
        label: 'Instagram',
        href: 'https://instagram.com/PLACEHOLDER_pessoal',
        text: '@PLACEHOLDER_pessoal',
        external: true,
      },
      {
        label: 'Instagram do archive',
        href: 'https://www.instagram.com/PLACEHOLDER_archive/',
        text: '@PLACEHOLDER_archive',
        external: true,
      },
      {
        label: 'Instagram do estúdio',
        href: 'https://www.instagram.com/PLACEHOLDER_estudio/',
        text: '@PLACEHOLDER_estudio',
        external: true,
      },
      {
        label: 'Site',
        href: 'https://example.com/PLACEHOLDER_site',
        text: 'example.com/PLACEHOLDER_site',
        external: true,
      },
    ]);
  });

  it('só mostra `@` para perfil; um post do Instagram mostra o endereço', () => {
    const post = { ...contact, instagram: 'https://instagram.com/p/xyz' };
    expect(contactLinks(post, UI.pt.contact)[1]?.text).toBe('instagram.com/p/xyz');
  });

  it('usa os rótulos do idioma da página', () => {
    expect(contactLinks(contact, UI.en.contact).map((link) => link.label)).toEqual([
      'Email',
      'Instagram',
      'Archive Instagram',
      'Studio Instagram',
      'Site',
    ]);
  });

  it('pula campo vazio e some sem dados (site.json de antes da caixa)', () => {
    const onlyEmail = {
      ...contact,
      instagram: '',
      studioInstagram: '',
      archiveInstagram: '',
      sites: [],
    };
    expect(contactLinks(onlyEmail, UI.pt.contact).map((link) => link.text)).toEqual([
      'gabi@example.com',
    ]);
    expect(contactLinks({ ...onlyEmail, email: '' }, UI.pt.contact)).toEqual([]);
    expect(contactLinks(undefined, UI.pt.contact)).toEqual([]);
  });

  it('esconde só a linha do Instagram do archive quando ele está vazio (#288)', () => {
    const labels = contactLinks({ ...contact, archiveInstagram: '' }, UI.pt.contact).map(
      (link) => link.label
    );
    expect(labels).toEqual(['E-mail', 'Instagram', 'Instagram do estúdio', 'Site']);
    const english = contactLinks({ ...contact, archiveInstagram: '' }, UI.en.contact);
    expect(english.map((link) => link.label)).toEqual([
      'Email',
      'Instagram',
      'Studio Instagram',
      'Site',
    ]);
  });
});
