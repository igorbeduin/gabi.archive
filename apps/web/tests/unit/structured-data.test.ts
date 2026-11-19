import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { type ContactInfo, localizeDocument, parseSiteConfig } from '@gabi/catalog';
import { describe, expect, it } from 'vitest';
import {
  buildStructuredData,
  personSameAs,
  type StructuredDataInput,
} from '../../src/lib/structured-data';

// JSON-LD do <head> (#547): nome do site, autora com os links do site.json e CreativeWork nos cases.
const SITE_JSON = join(import.meta.dirname, '../../../../packages/catalog/db/site.json');
const { site } = localizeDocument(
  parseSiteConfig(JSON.parse(readFileSync(SITE_JSON, 'utf8'))),
  'pt'
);

const contact: ContactInfo = {
  email: 'gabi@example.com',
  instagram: 'https://instagram.com/gabi',
  studioInstagram: 'https://instagram.com/estudio',
  archiveInstagram: 'https://instagram.com/gabi.archive',
  sites: [
    { label: 'Portfólio', url: 'https://portfolio.example/gabi' },
    { label: 'Repetido', url: 'https://instagram.com/gabi' },
  ],
};

const base: StructuredDataInput = {
  type: 'website',
  site,
  contact,
  title: 'Home',
  description: 'Descrição da página',
  url: 'https://gabi.archive/about',
  homeUrl: 'https://gabi.archive/',
  aboutUrl: 'https://gabi.archive/about',
  image: 'https://media.example/showcase/a-leste/a-leste-01.png',
  siteImage: 'https://gabi.archive/images/og-default.jpg',
  inLanguage: 'pt-BR',
};

describe('personSameAs', () => {
  it('Instagram pessoal e os sites da Gabi, sem repetir; archive e estúdio não são a pessoa', () => {
    expect(personSameAs(contact)).toEqual([
      'https://instagram.com/gabi',
      'https://portfolio.example/gabi',
    ]);
  });

  it('campo vazio e site.json sem contato não viram link', () => {
    expect(personSameAs({ ...contact, instagram: '', sites: [] })).toEqual([]);
    expect(personSameAs(undefined)).toEqual([]);
  });
});

describe('buildStructuredData', () => {
  it('WebSite com o nome do site, não o título da aba, e a URL da Home', () => {
    const data = buildStructuredData(base);
    expect(data['@type']).toBe('WebSite');
    expect(data.name).toBe('gabi.archive');
    expect(data.url).toBe('https://gabi.archive/');
    expect(data.inLanguage).toBe('pt-BR');
    // A imagem do site, não a da página: o WebSite é o mesmo em toda página.
    expect(data.image).toBe('https://gabi.archive/images/og-default.jpg');
  });

  it('a autora é a Person do site.json, com e-mail, sameAs e a página /about', () => {
    expect(buildStructuredData(base).author).toEqual({
      '@type': 'Person',
      name: site.author.name,
      jobTitle: site.author.jobTitle,
      url: 'https://gabi.archive/about',
      email: 'gabi@example.com',
      sameAs: ['https://instagram.com/gabi', 'https://portfolio.example/gabi'],
    });
  });

  it('sem contato, a Person não inventa e-mail nem perfis', () => {
    const author = buildStructuredData({ ...base, contact: undefined }).author;
    expect(author).not.toHaveProperty('email');
    expect(author).not.toHaveProperty('sameAs');
  });

  it('o case é CreativeWork com o título do case, a imagem e a autora', () => {
    const data = buildStructuredData({
      ...base,
      type: 'article',
      title: 'Leticila Piercer',
      url: 'https://gabi.archive/showcase/leticia-piercer',
      image: 'https://media.example/showcase/leticia-piercer/leticia-piercer-01.png',
    });
    expect(data).toMatchObject({
      '@type': 'CreativeWork',
      name: 'Leticila Piercer',
      description: 'Descrição da página',
      url: 'https://gabi.archive/showcase/leticia-piercer',
      image: 'https://media.example/showcase/leticia-piercer/leticia-piercer-01.png',
      author: { '@type': 'Person', name: site.author.name },
      isPartOf: { '@type': 'WebSite', name: 'gabi.archive', url: 'https://gabi.archive/' },
    });
  });
});
