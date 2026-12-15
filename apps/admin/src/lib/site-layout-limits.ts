import {
  ABOUT_CLIENTS_MAX,
  CONTACT_LINKS_MAX,
  CONTACT_SITE_LABEL_MAX,
  type ContactInfo,
  type LocalizedText,
  type SiteConfig,
} from '@gabi/catalog';
import { storedText } from './board-ui';

/**
 * Limites de layout do `site.json` (#596, #630, #714): uma checagem só, usada pela tela "Sobre e
 * contato" antes do save (`siteSaveBlocker`) e pela Function do PUT (#636), para uma aba antiga do
 * admin não gravar fora do layout. Os números são do `@gabi/catalog`; o schema de leitura não os
 * impõe, porque um `site.json` inválido derruba o site inteiro (#475), salvo o máximo de clientes,
 * que ele impõe desde a #625 (contando também as linhas vazias, que a tela tira antes do save).
 */

export const INSTAGRAM_FIELDS = ['instagram', 'studioInstagram', 'archiveInstagram'] as const;
export const CONTACT_FIELDS = ['email', ...INSTAGRAM_FIELDS] as const;
export type ContactField = (typeof CONTACT_FIELDS)[number];

/** Nome de cada contato fixo, como a tela o mostra. */
export const CONTACT_FIELD_LABELS: Record<`contact.${ContactField}`, string> = {
  'contact.email': 'E-mail',
  'contact.instagram': 'Instagram pessoal',
  'contact.studioInstagram': 'Instagram do estúdio',
  'contact.archiveInstagram': 'Instagram do archive',
};

/**
 * Aviso do limite de clientes (#596): aparece com a lista cheia, junto do "Adicionar cliente"
 * desligado, e é a mesma mensagem do save recusado acima do limite.
 */
export const CLIENTS_LIMIT_MESSAGE = `No máximo ${ABOUT_CLIENTS_MAX} clientes: mais que isso não cabe na página Sobre.`;

/**
 * Aviso do limite de contatos (#630): aparece com o "Adicionar site" desligado, quando mais um site
 * passaria do limite, e é a mesma mensagem do save recusado acima dele. Desde a #714 o limite é um
 * só, com ou sem mais de um Instagram.
 */
export const CONTACTS_LIMIT_MESSAGE = `No máximo ${CONTACT_LINKS_MAX} contatos, somando Instagrams, sites e e-mail: mais que isso não cabe na página Contato.`;

/** Aviso do rótulo de site acima do limite de caracteres (#630), no campo e no save recusado. */
export function siteLabelLimitMessage(index: number): string {
  return `O rótulo do site ${index + 1} passa de ${CONTACT_SITE_LABEL_MAX} caracteres: mais que isso não cabe na página Contato.`;
}

/**
 * Aviso do rótulo de um Instagram ou do e-mail acima do limite de caracteres (#714), em PT ou EN, no
 * campo e no save recusado. `path` é o do campo, `contact.<campo>Label`.
 */
export function contactLabelLimitMessage(path: string): string {
  const field = path.replace(/Label$/, '') as keyof typeof CONTACT_FIELD_LABELS;
  return `O rótulo de “${CONTACT_FIELD_LABELS[field]}” passa de ${CONTACT_SITE_LABEL_MAX} caracteres: mais que isso não cabe na página Contato.`;
}

/**
 * Caracteres de um rótulo, contados como o site os conta (`labelFit`): por ponto de código, sem as
 * pontas e em NFC, para um acento composto ("o" + U+0301) contar um só.
 */
export function siteLabelLength(label: string): number {
  return [...label.trim().normalize('NFC')].length;
}

/**
 * Itens de lista (clientes, branding) sem PT nem EN: a linha que a pessoa
 * adicionou e deixou vazia não vira um nome em branco no site.
 */
export function withoutBlankItems(list: readonly LocalizedText[]): LocalizedText[] {
  return list.filter((item) => storedText(item, 'pt').trim() || storedText(item, 'en').trim());
}

/** Sites sem rótulo nem link: a linha adicionada e deixada vazia não vai ao banco. */
export function withoutBlankSites(contact: ContactInfo): ContactInfo {
  return {
    ...contact,
    sites: contact.sites.filter((site) => site.label.trim() || site.url.trim()),
  };
}

/**
 * Links que a `/contato` mostra (#630): cada Instagram e o e-mail preenchidos e cada linha de site,
 * inclusive a que acabou de ser adicionada e ainda está vazia (ela ocupa a vaga no formulário).
 */
export function contactCount(contact: ContactInfo): number {
  return CONTACT_FIELDS.filter((field) => contact[field].trim()).length + contact.sites.length;
}

/** Clientes acima do limite (#596); as linhas deixadas vazias não contam. */
export function clientsLimitBlocker(config: SiteConfig): string | null {
  return withoutBlankItems(config.about.clients).length > ABOUT_CLIENTS_MAX
    ? CLIENTS_LIMIT_MESSAGE
    : null;
}

/**
 * Contatos acima do limite e rótulo de site (#630) ou de Instagram e e-mail (#714, PT ou EN) acima
 * do limite de caracteres. Os sites deixados vazios não contam: o save não os grava.
 */
export function contactLimitBlocker(config: SiteConfig): string | null {
  if (!config.contact) {
    return null;
  }
  const contact = withoutBlankSites(config.contact);
  if (contactCount(contact) > CONTACT_LINKS_MAX) {
    return CONTACTS_LIMIT_MESSAGE;
  }
  const label = CONTACT_FIELDS.find((field) =>
    (['pt', 'en'] as const).some(
      (locale) =>
        siteLabelLength(storedText(contact[`${field}Label`], locale)) > CONTACT_SITE_LABEL_MAX
    )
  );
  if (label) {
    return contactLabelLimitMessage(`contact.${label}Label`);
  }
  const long = contact.sites.findIndex(
    (site) => siteLabelLength(site.label) > CONTACT_SITE_LABEL_MAX
  );
  // O índice da tela, que conta as linhas vazias.
  return long === -1
    ? null
    : siteLabelLimitMessage(config.contact.sites.indexOf(contact.sites[long]));
}

/** Todos os limites de layout, na ordem da tela: o primeiro que o documento passa, ou null. */
export function siteLayoutBlocker(config: SiteConfig): string | null {
  return clientsLimitBlocker(config) ?? contactLimitBlocker(config);
}
