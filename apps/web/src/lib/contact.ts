import type { ContactInfo } from '@gabi/catalog';
import type { UiStrings } from './i18n';

/** Uma linha da caixa de contato (#266). */
export type ContactLink = { label: string; href: string; text: string; external: boolean };

/** Perfil do Instagram mostra o `@` em vez da URL; outro link mostra a URL sem o `https://`. */
function displayUrl(url: string, instagram: boolean): string {
  const { hostname, pathname } = new URL(url);
  const path = pathname.replace(/\/+$/, '');
  // Só perfil (um segmento) vira `@`: um post (`/p/…`) mostra o endereço.
  if (instagram && /^\/[^/]+$/.test(path)) {
    return `@${path.slice(1)}`;
  }
  return `${hostname.replace(/^www\./, '')}${path}`;
}

/**
 * As linhas da caixa de contato, na ordem: e-mail, Instagram pessoal, do
 * archive, do estúdio e os outros sites. Campo vazio não vira linha; sem
 * nenhuma linha, a caixa não aparece. O `site.json` já garante `https:` e e-mail sem parâmetro.
 */
export function contactLinks(
  contact: ContactInfo | undefined,
  t: UiStrings['contact']
): ContactLink[] {
  if (!contact) {
    return [];
  }
  const links: ContactLink[] = [];
  if (contact.email) {
    links.push({
      label: t.email,
      href: `mailto:${contact.email}`,
      text: contact.email,
      external: false,
    });
  }
  for (const [url, label] of [
    [contact.instagram, t.instagram],
    [contact.archiveInstagram, t.archiveInstagram],
    [contact.studioInstagram, t.studioInstagram],
  ] as const) {
    if (url) {
      links.push({ label, href: url, text: displayUrl(url, true), external: true });
    }
  }
  for (const site of contact.sites) {
    links.push({
      label: site.label,
      href: site.url,
      text: displayUrl(site.url, false),
      external: true,
    });
  }
  return links;
}
