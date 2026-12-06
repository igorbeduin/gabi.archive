import type { ContactInfo, Resolved } from '@gabi/catalog';
import type { UiStrings } from './i18n';

/** De que campo do `contact` veio o link (`data-contact-link` na `/contato`). */
export type ContactLinkKey =
  | 'instagram'
  | 'archiveInstagram'
  | 'studioInstagram'
  | 'site'
  | 'email';

/**
 * Um link do card "Let’s talk!" da `/contato` (#268, #540): o rótulo é só o nome. O e-mail não é
 * `mailto:` (#713): abre na página a caixinha com o endereço (`address`), sem `href`.
 */
export type ContactLink =
  | { key: Exclude<ContactLinkKey, 'email'>; label: string; href: string }
  | { key: 'email'; label: string; address: string };

/** Os links com rótulo editável no admin (#714): cada um tem o campo `<key>Label` no `contact`. */
const LABELED_KEYS = ['instagram', 'archiveInstagram', 'studioInstagram', 'email'] as const;
type LabeledKey = (typeof LABELED_KEYS)[number];

/**
 * O rótulo do link `key` (#714): o do admin, já no idioma da página (`localizeDocument`, EN vazio
 * cai no PT), ou, vazio ou ausente, o padrão do idioma em `t`.
 */
export function contactLabel(
  contact: Resolved<ContactInfo>,
  key: LabeledKey,
  t: UiStrings['contactPage']
): string {
  return contact[`${key}Label`]?.trim() || t[key];
}

/**
 * Os links da `/contato` (#540), na ordem: Instagram pessoal, do archive, do
 * estúdio, cada site e por último o e-mail. Todo campo preenchido vira link;
 * campo vazio não vira. O `site.json` já garante `https:` e e-mail sem parâmetro. O e-mail vem
 * com o endereço, não com um `mailto:` (#713).
 * `contact` vem do `localizeDocument`, com os rótulos do admin já no idioma da página.
 */
export function contactLinks(
  contact: Resolved<ContactInfo> | undefined,
  t: UiStrings['contactPage']
): ContactLink[] {
  if (!contact) {
    return [];
  }
  const links: ContactLink[] = [];
  for (const key of ['instagram', 'archiveInstagram', 'studioInstagram'] as const) {
    if (contact[key]) {
      links.push({
        key,
        label: contactLabel(contact, key, t),
        href: contact[key],
      });
    }
  }
  for (const site of contact.sites) {
    links.push({ key: 'site', label: site.label, href: site.url });
  }
  if (contact.email) {
    links.push({
      key: 'email',
      label: contactLabel(contact, 'email', t),
      address: contact.email,
    });
  }
  return links;
}
