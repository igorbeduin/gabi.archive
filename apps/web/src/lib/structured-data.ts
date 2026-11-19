/**
 * Dado estruturado (JSON-LD, schema.org) do `<head>` (#547). Função pura: o SeoHead monta o
 * objeto aqui e o escreve com `jsonLdSafe` (#183).
 *
 * Só dado que já está no banco (`site.json`): nome, cargo, e-mail e links públicos do `contact`
 * (os da `/contato`). Nome completo e outros perfis não se inventam; o que faltar é pergunta ao dono (#547).
 */
import type { ContactInfo, ResolvedSiteConfig } from '@gabi/catalog';

export type StructuredDataInput = {
  /** `article` = case do Showcase (`CreativeWork`); o resto é `WebSite`. */
  type: 'website' | 'article';
  /** Já no idioma da página (`localizeDocument`). */
  site: ResolvedSiteConfig['site'];
  contact: ContactInfo | undefined;
  /** Título da página sem o modelo do site: no case, o título do case. */
  title: string;
  description: string;
  /** URL canônica da página. */
  url: string;
  /** Home no idioma da página: a URL do site. */
  homeUrl: string;
  /** `/about` no idioma da página: a página da autora. */
  aboutUrl: string;
  /** Imagem da página (o `og:image`): a do case no `CreativeWork`. */
  image: string;
  /** Imagem padrão do site (`site.ogImage` resolvida): a do `WebSite`, igual em toda página. */
  siteImage: string;
  /** Idioma da página no formato do `<html lang>` (`pt-BR`, `en`). */
  inLanguage: string;
};

/**
 * Perfis da própria Gabi, para o `sameAs`: o Instagram pessoal e os outros sites dela. Os
 * Instagram do archive e do estúdio não são a pessoa, então ficam de fora.
 */
export function personSameAs(contact: ContactInfo | undefined): string[] {
  if (!contact) {
    return [];
  }
  const links = [contact.instagram, ...contact.sites.map((site) => site.url)].filter(Boolean);
  return [...new Set(links)];
}

function person(input: StructuredDataInput) {
  const sameAs = personSameAs(input.contact);
  return {
    '@type': 'Person',
    name: input.site.author.name,
    jobTitle: input.site.author.jobTitle,
    url: input.aboutUrl,
    ...(input.contact?.email ? { email: input.contact.email } : {}),
    ...(sameAs.length > 0 ? { sameAs } : {}),
  };
}

/** O objeto JSON-LD da página: `WebSite` (nome do site, não o título da aba) ou `CreativeWork`. */
export function buildStructuredData(input: StructuredDataInput): Record<string, unknown> {
  const author = person(input);
  if (input.type === 'article') {
    return {
      '@context': 'https://schema.org',
      '@type': 'CreativeWork',
      name: input.title,
      description: input.description,
      url: input.url,
      image: input.image,
      inLanguage: input.inLanguage,
      author,
      isPartOf: { '@type': 'WebSite', name: input.site.name, url: input.homeUrl },
    };
  }
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: input.site.name,
    description: input.site.description,
    url: input.homeUrl,
    image: input.siteImage,
    inLanguage: input.inLanguage,
    author,
  };
}
