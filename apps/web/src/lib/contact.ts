import type { ContactInfo } from '@gabi/catalog';
import type { UiStrings } from './i18n';

/** De que campo do `contact` veio o link (`data-contact-link` na `/contato`). */
export type ContactLinkKey =
  | 'instagram'
  | 'archiveInstagram'
  | 'studioInstagram'
  | 'site'
  | 'email';

/** Um link do card "Let’s talk!" da `/contato` (#268, #540): o rótulo é só o nome. */
export type ContactLink = { key: ContactLinkKey; label: string; href: string; external: boolean };

/**
 * Os links da `/contato` (#540), na ordem: Instagram pessoal, do archive, do
 * estúdio, cada site e por último o e-mail. Todo campo preenchido vira link;
 * campo vazio não vira. O `site.json` já garante `https:` e e-mail sem parâmetro.
 */
export function contactLinks(
  contact: ContactInfo | undefined,
  t: UiStrings['contactPage']
): ContactLink[] {
  if (!contact) {
    return [];
  }
  const links: ContactLink[] = [];
  for (const [key, url, label] of [
    ['instagram', contact.instagram, t.instagram],
    ['archiveInstagram', contact.archiveInstagram, t.archiveInstagram],
    ['studioInstagram', contact.studioInstagram, t.studioInstagram],
  ] as const) {
    if (url) {
      links.push({ key, label, href: url, external: true });
    }
  }
  for (const site of contact.sites) {
    links.push({ key: 'site', label: site.label, href: site.url, external: true });
  }
  if (contact.email) {
    links.push({ key: 'email', label: t.email, href: `mailto:${contact.email}`, external: false });
  }
  return links;
}
