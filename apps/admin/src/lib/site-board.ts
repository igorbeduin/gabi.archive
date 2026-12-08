import {
  ABOUT_CLIENTS_MAX,
  CONTACT_LINKS_MAX,
  CONTACT_SITE_LABEL_MAX,
  type ContactInfo,
  DEFAULT_SITE_COLORS,
  hexContrast,
  isHexColor,
  isLocalizedObject,
  type Locale,
  type LocalizedLines,
  type LocalizedText,
  lowContrastSiteColor,
  parseHexColorInput,
  SITE_COLOR_INK,
  SITE_COLOR_KEYS,
  SITE_COLOR_LABELS,
  SITE_COLOR_MIN_CONTRAST,
  type SiteColorKey,
  type SiteConfig,
  setLocalized,
  siteColorContrast,
} from '@gabi/catalog';
import { AdminApiError, type BaseVersion, fetchSiteConfigFromR2, putSiteConfig } from './admin-api';
import {
  escapeHtml,
  localizedInputs,
  localizedTextareas,
  removeButton,
  SAVED_TOAST,
  showToast,
  storedText,
  syncColorPair,
} from './board-ui';
import {
  applySparklesAction,
  applySparklesInput,
  previewSparkles,
  SPARKLES_HINT,
  sparklesBlocker,
  sparklesChangeKey,
  sparklesMarkup,
  syncSparklesControls,
  syncSparklesFallback,
} from './sparkles-editor';
import { mountSparklesPreview, type SparklesPreview } from './sparkles-preview';
import { requireEl, setR2Status, syncSaveControls } from './table-board';

/**
 * Tela "Sobre e contato" (#130, cartões por seção na #414): os campos traduzíveis do `site.json`
 * (`SITE_LOCALIZED_PATHS`) com PT e EN lado a lado. Cada campo tem
 * `data-field="<caminho no documento>"` (PT) e `"<caminho>-en"` (EN).
 */

/** O bloco em `locale`, uma linha por linha, sem cair no PT (ver `storedText`). */
export function storedLines(value: LocalizedLines, locale: Locale): string {
  if (!isLocalizedObject(value)) {
    return locale === 'pt' ? value.join('\n') : '';
  }
  return ((locale === 'pt' ? value.pt : value.en) ?? []).join('\n');
}

/** Texto da textarea → linhas, sem as vazias. */
export function textToLines(text: string): string[] {
  return text
    .split('\n')
    .map((line) => line.trimEnd())
    .filter((line) => line.trim() !== '');
}

/**
 * Itens de lista (clientes, branding) sem PT nem EN: a linha que a pessoa
 * adicionou e deixou vazia não vira um nome em branco no site.
 */
export function withoutBlankItems(list: readonly LocalizedText[]): LocalizedText[] {
  return list.filter((item) => storedText(item, 'pt').trim() || storedText(item, 'en').trim());
}

function getAt(root: unknown, path: string): unknown {
  return path
    .split('.')
    .reduce<unknown>(
      (node, key) =>
        node && typeof node === 'object' ? (node as Record<string, unknown>)[key] : undefined,
      root
    );
}

function setAt(root: unknown, path: string, value: unknown): void {
  const keys = path.split('.');
  const last = keys.pop();
  const parent = getAt(root, keys.join('.'));
  if (last !== undefined && parent && typeof parent === 'object') {
    (parent as Record<string, unknown>)[last] = value;
  }
}

/**
 * Grava `value` em `locale` no campo `path` sem apagar o outro idioma.
 * `role` da trajetória é opcional: os dois idiomas vazios gravam `null`.
 */
export function setLocalizedField(
  config: SiteConfig,
  path: string,
  locale: Locale,
  value: string | string[]
): void {
  const current = getAt(config, path) ?? (Array.isArray(value) ? [] : '');
  const next = setLocalized(current as LocalizedText | string[], locale, value);
  const empty = next === '' || (isLocalizedObject(next) && next.pt === '' && !next.en);
  const optional = path.startsWith('about.trajectory.') && path.endsWith('.role');
  setAt(config, path, optional && empty ? null : next);
}

const LIST_FIELDS = {
  'about.clients': 'Cliente',
  'about.branding': 'Branding',
} as const;
type ListField = keyof typeof LIST_FIELDS;

function isListField(value: string | undefined): value is ListField {
  return value !== undefined && value in LIST_FIELDS;
}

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
  return `O rótulo de “${FIELD_LABELS[path.replace(/Label$/, '')]}” passa de ${CONTACT_SITE_LABEL_MAX} caracteres: mais que isso não cabe na página Contato.`;
}

/**
 * Caracteres de um rótulo, contados como o site os conta (`labelFit`): por ponto de código, sem as
 * pontas e em NFC, para um acento composto ("o" + U+0301) contar um só.
 */
export function siteLabelLength(label: string): number {
  return [...label.trim().normalize('NFC')].length;
}

/** Contatos do site (#266), mostrados na `/contato`: `site.json` de antes deles não tem o bloco. */
export function emptyContact(): ContactInfo {
  return { email: '', instagram: '', studioInstagram: '', archiveInstagram: '', sites: [] };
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

/**
 * O que impede o save antes de gravar: clientes acima do limite (#596), contatos acima do limite e
 * rótulo de site (#630) ou de Instagram e e-mail (#714, PT ou EN) acima do limite de caracteres.
 * As linhas deixadas vazias não contam: o save não as grava (`configToSave`).
 */
export function siteSaveBlocker(config: SiteConfig): string | null {
  if (withoutBlankItems(config.about.clients).length > ABOUT_CLIENTS_MAX) {
    return CLIENTS_LIMIT_MESSAGE;
  }
  const color = siteColorBlocker(config) ?? sparklesBlocker(config);
  if (color) {
    return color;
  }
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

/** O documento que vai ao R2: sem as linhas deixadas vazias nas listas e nos sites. */
export function configToSave(config: SiteConfig, updatedAt: string): SiteConfig {
  const { colors, ...rest } = config;
  // Cores (#748): só as definidas; sem nenhuma, o campo sai (o site usa a paleta da #702).
  const definedColors = Object.fromEntries(
    Object.entries(colors ?? {}).filter(([, value]) => value !== undefined)
  );
  return structuredClone({
    ...rest,
    ...(Object.keys(definedColors).length > 0 ? { colors: definedColors } : {}),
    updatedAt,
    about: {
      ...config.about,
      clients: withoutBlankItems(config.about.clients),
      branding: withoutBlankItems(config.about.branding),
    },
    ...(config.contact ? { contact: withoutBlankSites(config.contact) } : {}),
  });
}

/**
 * Botões dos sites do contato: `add-site` devolve o campo que recebe o foco,
 * `remove-site` tira a linha `index`. Outra ação, ou `add-site` com os contatos no limite (#630):
 * `false`, nada mudou.
 */
export function applyContactAction(
  config: SiteConfig,
  action: string | undefined,
  index: number
): string | null | false {
  if (action === 'add-site') {
    config.contact ??= emptyContact();
    if (contactsFull(config.contact)) {
      return false;
    }
    config.contact.sites.push({ label: '', url: '' });
    return `sites.${config.contact.sites.length - 1}.label`;
  }
  if (action === 'remove-site') {
    config.contact?.sites.splice(index, 1);
    return null;
  }
  return false;
}

const INSTAGRAM_FIELDS = ['instagram', 'studioInstagram', 'archiveInstagram'] as const;
const CONTACT_FIELDS = ['email', ...INSTAGRAM_FIELDS] as const;
type ContactField = (typeof CONTACT_FIELDS)[number];

/**
 * Grava um campo do contato. `name` é `email`, `instagram`, `studioInstagram`,
 * `archiveInstagram` ou `sites.<i>.label` / `sites.<i>.url`. O texto vai sem espaços nas pontas, e
 * o rótulo de site em NFC (#630), como `siteLabelLength` o conta.
 */
export function setContactField(config: SiteConfig, name: string, value: string): void {
  config.contact ??= emptyContact();
  const text = value.trim();
  if ((CONTACT_FIELDS as readonly string[]).includes(name)) {
    config.contact[name as ContactField] = text;
    return;
  }
  const match = /^sites\.(\d+)\.(label|url)$/.exec(name);
  const site = match ? config.contact.sites[Number(match[1])] : undefined;
  if (match && site) {
    if (match[2] === 'label') {
      site.label = text.normalize('NFC');
    } else {
      site.url = text;
    }
  }
}

/** Mensagem do 409 nesta tela: o `STALE_DOCUMENT_ERROR` das boards fala de "lista". */
export const SITE_STALE_ERROR = 'O site.json mudou em outra aba. Recarregue antes de salvar.';

/** Rótulo de cada campo, para a mensagem de campo obrigatório. */
const FIELD_LABELS: Record<string, string> = {
  'site.titleTemplate': 'Modelo do título',
  'site.description': 'Descrição',
  'site.author.jobTitle': 'Cargo da autora',
  'contact.email': 'E-mail',
  'contact.instagram': 'Instagram pessoal',
  'contact.studioInstagram': 'Instagram do estúdio',
  'contact.archiveInstagram': 'Instagram do archive',
};

/** `ZodError` → "Preencha …" com o rótulo do campo, quando é um campo conhecido. */
export function saveErrorMessage(err: unknown): string {
  const issue = (err as { issues?: { path?: (string | number)[] }[] }).issues?.[0];
  if (issue?.path) {
    const path = issue.path.filter((key) => key !== 'pt' && key !== 'en').join('.');
    const site = /^contact\.sites\.(\d+)\.(label|url)$/.exec(path);
    if (site) {
      const what = site[2] === 'url' ? 'o link (https://…)' : 'o rótulo';
      return `Confira ${what} do site ${Number(site[1]) + 1} do contato.`;
    }
    if (path.startsWith('contact.')) {
      const hint = path === 'contact.email' ? '' : ' (https://instagram.com/…)';
      return `Confira “${FIELD_LABELS[path] ?? path}”${hint} no contato.`;
    }
    return `Preencha o PT de “${FIELD_LABELS[path] ?? path}”.`;
  }
  return err instanceof Error ? err.message : 'Falha ao salvar.';
}

/** Falha do PUT → mensagem do toast: 409 é outra aba; o resto, a do servidor ou a do schema. */
function putErrorMessage(err: unknown): string {
  if (err instanceof AdminApiError) {
    return err.status === 409 ? SITE_STALE_ERROR : err.message;
  }
  return saveErrorMessage(err);
}

/** Campo traduzível (texto ou linhas) como texto comparável: `'x'` e `{ pt: 'x' }` são o mesmo. */
function localizedKey(value: unknown): string {
  return JSON.stringify(isLocalizedObject(value) ? [value.pt, value.en ?? ''] : [value ?? '', '']);
}

/** O documento como texto comparável: os campos fixos, na ordem, e cada lista como texto por item. */
export type SiteChangeKeys = { fields: string[]; lists: string[][] };

/**
 * O que conta como alteração em `config`. O quadro guarda isto do `site.json` salvo, no load e no
 * save, em vez de refazer a cada tecla (#467).
 */
export function siteChangeKeys(config: SiteConfig): SiteChangeKeys {
  const { about, site, contact = emptyContact() } = configToSave(config, '');
  return {
    fields: [
      ...about.manifesto.map((block) => localizedKey(block.lines)),
      ...[about.footer.location, about.footer.role].map(localizedKey),
      ...[site.titleTemplate, site.description, site.author.jobTitle].map(localizedKey),
      ...CONTACT_FIELDS.map((field) => contact[field]),
      ...CONTACT_FIELDS.map((field) => localizedKey(contact[`${field}Label`])),
      ...COLOR_FIELDS.map((field) => config.colors?.[field] ?? ''),
      // Brilhinhos (#770): a seção inteira conta como um campo.
      sparklesChangeKey(config),
    ],
    lists: [
      about.clients.map(localizedKey),
      about.branding.map(localizedKey),
      about.trajectory.map((job) => [job.title, job.period, job.role].map(localizedKey).join()),
      contact.sites.map((entry) => JSON.stringify([entry.label, entry.url])),
    ],
  };
}

/**
 * Itens que entraram ou saíram da lista; um item editado conta uma vez. Os itens que ficaram e
 * mudaram de posição contam um cada: trocar o texto de dois clientes entre si conta dois (#467);
 * tirar ou pôr um item não conta os que só andaram com ele.
 */
function listChangeCount(before: readonly string[], after: readonly string[]): number {
  const left = [...before];
  const kept: string[] = [];
  let added = 0;
  for (const item of after) {
    const index = left.indexOf(item);
    if (index === -1) {
      added += 1;
    } else {
      left.splice(index, 1);
      kept.push(item);
    }
  }
  // Os mesmos itens que ficaram, na ordem do `before`: tira deles uma ocorrência de cada que saiu.
  const gone = [...left];
  const keptBefore = before.filter((item) => {
    const index = gone.indexOf(item);
    if (index !== -1) {
      gone.splice(index, 1);
    }
    return index === -1;
  });
  const moved = kept.filter((item, i) => item !== keptBefore[i]).length;
  return Math.max(added, left.length) + moved;
}

/**
 * Alterações de `current` em relação a `before` (o `siteChangeKeys` do `site.json` que está no R2),
 * para a contagem do Salvar e da barra do pé (#414). Um campo mudado conta um; numa lista
 * (clientes, branding, trajetória, sites do contato), cada item que entrou, saiu, mudou ou trocou
 * de posição conta um. Linha deixada vazia não conta: o save não a grava (`configToSave`).
 */
export function siteChangeCount(before: SiteChangeKeys, current: SiteConfig): number {
  const after = siteChangeKeys(current);
  const fields = after.fields.filter((key, i) => key !== before.fields[i]).length;
  return after.lists.reduce(
    (count, list, i) => count + listChangeCount(before.lists[i] ?? [], list),
    fields
  );
}

/**
 * Um cartão por seção: título, a linha de explicação (quando ajuda) e os campos (`body`, já
 * montado, markup confiável). Nome, título e explicação são escapados aqui, mesmo sendo
 * constantes hoje (#458).
 */
export function sectionCard(name: string, title: string, hint: string, body: string): string {
  return `<section class="site-form__section" data-section="${escapeHtml(name)}">
      <h2>${escapeHtml(title)}</h2>${hint ? `<p class="edit-form__hint">${escapeHtml(hint)}</p>` : ''}
      ${body}
    </section>`;
}

function jobFields(job: SiteConfig['about']['trajectory'][number], index: number): string {
  const base = `about.trajectory.${index}`;
  return `<fieldset class="site-form__group" data-job="${index}">
      <legend>Cargo ${index + 1}</legend>
      <div class="site-form__job">
        ${localizedInputs(`${base}.title`, 'Onde', job.title)}
        ${localizedInputs(`${base}.period`, 'Período', job.period)}
        ${localizedInputs(`${base}.role`, 'Função', job.role ?? '')}
      </div>
      <button type="button" class="board__btn board__btn--danger" data-action="remove-job" data-index="${index}">Remover cargo</button>
    </fieldset>`;
}

/** Campo do contato; com `invalidHint`, marcado inválido e descrito pelo aviso com esse id. */
function contactInput(
  name: string,
  label: string,
  value: string,
  type: 'text' | 'url' | 'email' = 'text',
  invalidHint?: string
): string {
  const invalid = invalidHint
    ? ` aria-invalid="true" aria-describedby="${escapeHtml(invalidHint)}"`
    : '';
  return `<label class="edit-form__label"><span>${escapeHtml(label)}</span>
        <input type="${type}" data-contact-field="${escapeHtml(name)}" value="${escapeHtml(value)}"${invalid} />
      </label>`;
}

/** Id do aviso de rótulo longo do site `index`, para o `aria-describedby` do campo. */
const labelLimitId = (index: number) => `site-label-limit-${index}`;

/**
 * Um aviso de limite (#596, #630): id (para o `aria-describedby`), o atributo `data-` que o marca,
 * o valor dele (vazio = atributo sem valor) e o texto. É a fonte única das duas formas do aviso: em
 * markup, no desenho da tela (`hintMarkup`), e no DOM, quando muda enquanto se digita
 * (`hintElement`).
 */
export type LimitHint = { id: string; attribute: string; value: string; text: string };

/** O aviso em markup, com tudo escapado. */
export function hintMarkup({ id, attribute, value, text }: LimitHint): string {
  const marker = value ? `${attribute}="${escapeHtml(value)}"` : attribute;
  return `<p class="edit-form__hint" id="${escapeHtml(id)}" ${marker}>${escapeHtml(text)}</p>`;
}

/** O mesmo aviso montado pelo DOM, com o texto como `textContent`. */
export function hintElement({ id, attribute, value, text }: LimitHint): HTMLElement {
  const hint = document.createElement('p');
  hint.className = 'edit-form__hint';
  hint.id = id;
  hint.setAttribute(attribute, value);
  hint.textContent = text;
  return hint;
}

/** Aviso de rótulo acima do limite (#630), logo abaixo da linha do site `index`. */
export const siteLabelLimitHint = (index: number): LimitHint => ({
  id: labelLimitId(index),
  attribute: 'data-site-label-limit',
  value: String(index),
  text: siteLabelLimitMessage(index),
});

/** Id do aviso do limite de contatos, para o `aria-describedby` do "Adicionar site". */
const CONTACTS_LIMIT_ID = 'site-contacts-limit';

/** Aviso do limite de contatos (#630), logo abaixo do "Adicionar site" desligado. */
export const contactsLimitHint = (message: string): LimitHint => ({
  id: CONTACTS_LIMIT_ID,
  attribute: 'data-contacts-limit',
  value: '',
  text: message,
});

/** Aviso do limite de clientes (#596), logo abaixo do "Adicionar cliente" desligado. */
export const clientsLimitHint = (): LimitHint => ({
  id: 'site-clients-limit',
  attribute: 'data-clients-limit',
  value: '',
  text: CLIENTS_LIMIT_MESSAGE,
});

/** Os contatos já no limite: mais um site passaria dele (#630). */
const contactsFull = (contact: ContactInfo) => contactCount(contact) >= CONTACT_LINKS_MAX;

/** "Adicionar site" (#630): desligado, com o aviso embaixo, com os contatos no limite. */
function addSiteMarkup(contact: ContactInfo): string {
  const full = contactsFull(contact);
  return `<button type="button" class="board__btn" data-action="add-site"${full ? ` disabled aria-describedby="${CONTACTS_LIMIT_ID}"` : ''}>Adicionar site</button>${full ? hintMarkup(contactsLimitHint(CONTACTS_LIMIT_MESSAGE)) : ''}`;
}

function contactFields(contact: ContactInfo): string {
  const sites = contact.sites
    .map((site, i) => {
      const long = siteLabelLength(site.label) > CONTACT_SITE_LABEL_MAX;
      return `<div class="site-form__item" data-contact-site="${i}">
          ${contactInput(`sites.${i}.label`, `Site ${i + 1}: rótulo`, site.label, 'text', long ? labelLimitId(i) : undefined)}
          ${contactInput(`sites.${i}.url`, `Site ${i + 1}: link`, site.url, 'url')}
          ${removeButton(`data-action="remove-site" data-index="${i}"`, `Tirar site ${i + 1}`)}
        </div>${long ? hintMarkup(siteLabelLimitHint(i)) : ''}`;
    })
    .join('');
  // Cada link com o rótulo dele embaixo, PT e EN (#714); o aviso de rótulo longo entra pelo
  // `syncContactLabel`, depois do desenho.
  const fields = (['email', 'instagram', 'archiveInstagram', 'studioInstagram'] as const)
    .map((field) => {
      const name = FIELD_LABELS[`contact.${field}`] ?? '';
      const email = field === 'email';
      return `${contactInput(field, email ? name : `${name} (https://instagram.com/…)`, contact[field], email ? 'email' : 'url')}
      ${localizedInputs(`contact.${field}Label`, `${name}: rótulo`, contact[`${field}Label`] ?? '')}`;
    })
    .join('');
  return `${fields}
      <h3>Outros sites</h3>
      ${sites}
      ${addSiteMarkup(contact)}`;
}

/**
 * Clientes e branding: grade de campos, cada um com o X de tirar, e "Adicionar …" no fim. Com os
 * clientes no limite (#596), o "Adicionar cliente" fica desligado e o aviso aparece embaixo.
 */
function listFields(config: SiteConfig): string {
  return (Object.keys(LIST_FIELDS) as ListField[])
    .map((field) => {
      const label = LIST_FIELDS[field];
      const list = getAt(config, field) as LocalizedText[];
      const full = field === 'about.clients' && list.length >= ABOUT_CLIENTS_MAX;
      const items = list
        .map(
          (item, i) => `<div class="site-form__item" data-list-item="${field}">
          ${localizedInputs(`${field}.${i}`, `${label} ${i + 1}`, item)}
          ${removeButton(`data-action="remove-item" data-list="${field}" data-index="${i}"`, `Tirar ${label.toLowerCase()} ${i + 1}`)}
        </div>`
        )
        .join('');
      return `<h3>${field === 'about.clients' ? 'Clientes' : 'Branding'}</h3>
      <div class="site-form__list">${items}</div>
      <button type="button" class="board__btn" data-action="add-item" data-list="${field}"${full ? ' disabled aria-describedby="site-clients-limit"' : ''}>Adicionar ${label.toLowerCase()}</button>${
        full ? hintMarkup(clientsLimitHint()) : ''
      }`;
    })
    .join('');
}

/** Campos de cor do `site.json` (#748): os itens do menu da Home e as bandejas do /colagens. */
const COLOR_FIELDS = [...SITE_COLOR_KEYS, 'colagensTray'] as const;
type ColorField = (typeof COLOR_FIELDS)[number];

function isColorField(value: string | undefined): value is ColorField {
  return (COLOR_FIELDS as readonly (string | undefined)[]).includes(value);
}

/** Nome de cada cor na tela: o rótulo do item no menu da Home do site. */
const COLOR_LABELS: Readonly<Record<ColorField, string>> = {
  ...SITE_COLOR_LABELS,
  colagensTray: 'Bandejas do /colagens',
};

/** O branco do site (`$color-bg-light`): a flor e o halo do menu da flor no fundo do About. */
const SITE_WHITE = '#f2f2f2';

/**
 * Abaixo disto contra o branco do site, a flor branca e o halo branco do menu da flor quase somem
 * no fundo do About (#748). Só aviso: não impede o save. O rosa padrão (#ffc6f7) dá 1,27:1.
 */
export const ABOUT_WHITE_MIN_CONTRAST = 1.2;

/** Aviso do About claro demais (#748), na explicação da cor; vazio quando não se aplica. */
export function aboutWhiteWarning(color: string): string {
  const ratio = hexContrast(color, SITE_WHITE);
  return ratio < ABOUT_WHITE_MIN_CONTRAST
    ? ` Aviso: com ${formatRatio(ratio)}:1 contra o branco do site, a flor branca e o halo branco do menu da flor quase somem na página Sobre.`
    : '';
}

/** Razão de contraste com duas casas, para baixo: 4,496 aparece como 4,49 e não passa por 4,5. */
function formatRatio(ratio: number): string {
  return (Math.floor(ratio * 100) / 100).toFixed(2).replace('.', ',').replace(/,?0+$/, '');
}

/**
 * A cor em vigor no site: a do documento, se for hex válido, ou a padrão (a paleta da #702; a
 * bandeja sem cor segue a do About, como no site).
 */
export function siteColorOf(config: SiteConfig, field: ColorField): string {
  const value = config.colors?.[field];
  if (isHexColor(value)) {
    return value.toLowerCase();
  }
  return field === 'colagensTray' ? siteColorOf(config, 'about') : DEFAULT_SITE_COLORS[field];
}

/**
 * Grava a cor digitada ou escolhida (#748): vazio volta ao padrão (o campo sai do documento), hex
 * válido vai em minúsculas, e o resto fica como foi digitado, para o save ser recusado com o aviso
 * (`siteColorBlocker`) em vez de gravar a cor anterior em silêncio.
 */
export function setSiteColor(config: SiteConfig, field: ColorField, value: string): void {
  const color = parseHexColorInput(value);
  config.colors ??= {};
  if (color === null) {
    delete config.colors[field];
  } else {
    config.colors[field] = color ?? value.trim();
  }
}

/** Aviso do hex fora do formato, no campo e no save recusado. */
export function colorFormatMessage(field: ColorField): string {
  return `A cor de “${COLOR_LABELS[field]}” precisa ser um hex de 6 algarismos, como #1a2b3c.`;
}

/** Aviso do contraste baixo (#748), no campo e no save recusado. */
export function colorContrastMessage(field: SiteColorKey, color: string): string {
  return `A cor de “${COLOR_LABELS[field]}” (${color}) tem contraste de ${formatRatio(siteColorContrast(color))}:1 com a letra preta; o mínimo é ${formatRatio(SITE_COLOR_MIN_CONTRAST)}:1. Escolha uma cor mais clara.`;
}

/**
 * O que impede o save nas cores (#748): hex fora do formato ou, num item do menu, contraste abaixo
 * de 4,5:1 com a letra `#1a1a1a` (a mesma conta da Function, `lowContrastSiteColor`). A bandeja não
 * leva letra: só o formato.
 */
export function siteColorBlocker(config: SiteConfig): string | null {
  const field = COLOR_FIELDS.find((key) => {
    const value = config.colors?.[key];
    return value !== undefined && !isHexColor(value);
  });
  if (field) {
    return colorFormatMessage(field);
  }
  const low = lowContrastSiteColor(config.colors);
  return low ? colorContrastMessage(low, config.colors?.[low] ?? '') : null;
}

/** A linha de explicação de uma cor: formato, contraste ou o padrão. `invalid` marca o campo. */
function colorHint(config: SiteConfig, field: ColorField): { text: string; invalid: boolean } {
  const value = config.colors?.[field];
  if (value !== undefined && !isHexColor(value)) {
    return { text: colorFormatMessage(field), invalid: true };
  }
  const color = siteColorOf(config, field);
  if (field === 'colagensTray') {
    return {
      text: `${value === undefined ? 'Padrão: a cor do About me. ' : ''}A bandeja não leva letra: qualquer cor serve. Escolher a cor de um item grava uma cópia fixa: se o item mudar depois, a bandeja não acompanha.`,
      invalid: false,
    };
  }
  const ratio = siteColorContrast(color);
  if (ratio < SITE_COLOR_MIN_CONTRAST) {
    return { text: colorContrastMessage(field, color), invalid: true };
  }
  const base = `Contraste de ${formatRatio(ratio)}:1 com a letra preta.${field === 'about' ? aboutWhiteWarning(color) : ''}`;
  return {
    text: value === undefined ? `Padrão da paleta: ${color}. ${base}` : base,
    invalid: false,
  };
}

/** Os botões da bandeja: a cor em vigor de cada item do menu, para usar a mesma (#748). */
function trayPalette(config: SiteConfig): string {
  const tray = siteColorOf(config, 'colagensTray');
  const buttons = SITE_COLOR_KEYS.map((key) => {
    const color = siteColorOf(config, key);
    return `<button type="button" class="site-colors__swatch" data-action="tray-from" data-color="${key}" style="background-color: ${color}" aria-pressed="${tray === color}" aria-label="Usar a cor de “${escapeHtml(COLOR_LABELS[key])}” (${color})"></button>`;
  }).join('');
  return `<div class="site-colors__palette" role="group" aria-label="Cores dos itens do menu">${buttons}</div>`;
}

/**
 * Uma cor (#748): a amostra (o rótulo em preto sobre a cor; na bandeja, só a cor), o seletor, o
 * hex, a explicação com o contraste e "Usar o padrão". Toda cor que entra em `style` é hex validado
 * (`siteColorOf`); o texto digitado vai escapado.
 */
function colorItem(config: SiteConfig, field: ColorField): string {
  const label = escapeHtml(COLOR_LABELS[field]);
  const color = siteColorOf(config, field);
  const stored = config.colors?.[field];
  const hint = colorHint(config, field);
  const hintId = `site-color-${field}-hint`;
  const invalid = hint.invalid ? ' aria-invalid="true"' : '';
  const tray = field === 'colagensTray';
  return `<div class="site-colors__item" data-site-color-item="${field}">
        <span class="site-colors__sample${tray ? ' site-colors__sample--tray' : ''}" data-site-color-sample="${field}" style="background-color: ${color}; color: ${SITE_COLOR_INK}">${tray ? '' : label}</span>
        <label class="edit-form__label site-colors__picker"><span>Cor de “${label}”</span>
          <input type="color" data-site-color="${field}" value="${color}" />
        </label>
        <label class="edit-form__label"><span>Hex de “${label}”</span>
          <input type="text" data-site-color="${field}" value="${escapeHtml(stored ?? '')}" placeholder="${color}" maxlength="7" spellcheck="false" autocomplete="off" aria-describedby="${hintId}"${invalid} />
        </label>
        <button type="button" class="board__btn" data-action="color-default" data-color="${field}"${stored === undefined ? ' disabled' : ''}>Usar o padrão</button>
        <p class="edit-form__hint site-colors__hint" id="${hintId}" data-site-color-hint="${field}">${escapeHtml(hint.text)}</p>
        ${tray ? trayPalette(config) : ''}
      </div>`;
}

/** Cartão "Cores do menu" (#748): os seis itens e as bandejas. */
function colorFields(config: SiteConfig): string {
  return `<div class="site-colors">${COLOR_FIELDS.map((field) => colorItem(config, field)).join('')}</div>`;
}

/** Os botões da bandeja na cor em vigor de cada item, com o da cor que a bandeja usa marcado. */
function syncTraySwatches(item: Element, config: SiteConfig): void {
  const tray = siteColorOf(config, 'colagensTray');
  for (const swatch of item.querySelectorAll<HTMLButtonElement>('[data-action="tray-from"]')) {
    const key = swatch.dataset.color as SiteColorKey;
    const color = siteColorOf(config, key);
    swatch.style.setProperty('background-color', color);
    swatch.setAttribute('aria-pressed', String(color === tray));
    swatch.setAttribute('aria-label', `Usar a cor de “${COLOR_LABELS[key]}” (${color})`);
  }
}

/** Uma cor na tela: amostra, campos, explicação, "Usar o padrão" e, na bandeja, os botões. */
function syncColorItem(
  formEl: HTMLElement,
  config: SiteConfig,
  key: ColorField,
  source: HTMLInputElement | null
): void {
  const item = formEl.querySelector(`[data-site-color-item="${key}"]`);
  if (!item) {
    return;
  }
  item
    .querySelector<HTMLElement>('[data-site-color-sample]')
    ?.style.setProperty('background-color', siteColorOf(config, key));
  const { text, invalid } = colorHint(config, key);
  // O seletor e o hex; `source`, o campo editado, não é reescrito (o cursor não pula).
  syncColorPair(item, siteColorOf(config, key), config.colors?.[key] ?? '', invalid, source);
  const hint = item.querySelector('[data-site-color-hint]');
  if (hint) {
    hint.textContent = text;
  }
  const reset = item.querySelector<HTMLButtonElement>('[data-action="color-default"]');
  if (reset) {
    reset.disabled = config.colors?.[key] === undefined;
  }
  syncTraySwatches(item, config);
}

/**
 * Depois de uma cor mudar sem redesenhar a tela (o foco fica no campo): a cor editada e a bandeja,
 * que mostra as cores dos itens e, sem cor própria, segue a do About. Só hex validado
 * (`siteColorOf`) chega ao `style`. `source`, o campo editado, não é reescrito; a bandeja, que não
 * foi editada, também não tem o hex reescrito (`null`).
 */
function syncColorField(
  formEl: HTMLElement,
  config: SiteConfig,
  field: ColorField,
  source: HTMLInputElement
): void {
  syncColorItem(formEl, config, field, source);
  if (field !== 'colagensTray') {
    syncColorItem(formEl, config, 'colagensTray', null);
  }
}

/** A tela inteira (#414): uma coluna de cartões, um por seção, com PT e EN lado a lado. */
export function siteFormMarkup(config: SiteConfig): string {
  const { about, site } = config;
  const manifesto = about.manifesto
    .map((block, i) =>
      localizedTextareas(
        `about.manifesto.${i}.lines`,
        `Bloco ${i + 1} (${block.kind === 'staggered' ? 'escalonado' : 'parágrafo'})`,
        storedLines(block.lines, 'pt'),
        storedLines(block.lines, 'en')
      )
    )
    .join('');
  return [
    sectionCard(
      'manifesto',
      'Manifesto',
      'Cada linha do campo vira uma linha na página Sobre. O inglês pode quebrar as linhas de outro jeito.',
      manifesto
    ),
    sectionCard(
      'trajectory',
      'Trajetória',
      'Uma linha por cargo: onde, período e função.',
      `${about.trajectory.map(jobFields).join('')}
      <button type="button" class="board__btn" data-action="add-job">Adicionar cargo</button>`
    ),
    sectionCard('lists', 'Clientes e branding', '', listFields(config)),
    sectionCard(
      'footer',
      'Rodapé',
      '',
      `${localizedInputs('about.footer.location', 'Local', about.footer.location)}
      ${localizedInputs('about.footer.role', 'Função', about.footer.role)}`
    ),
    sectionCard(
      'contact',
      'Contato',
      'Os links da página /contato, nesta ordem: Instagrams, sites e e-mail. Campo vazio não aparece; sem telefone. Rótulo vazio usa o nome padrão da página.',
      contactFields(config.contact ?? emptyContact())
    ),
    sectionCard(
      'colors',
      'Cores do menu',
      `A cor de cada item do menu da Home, com a letra preta. A do About também é o fundo da página Sobre, a flor e o menu da flor, os brilhinhos e os detalhes rosa do site. Campo vazio usa a paleta padrão. O contraste com a letra precisa ser de pelo menos ${formatRatio(SITE_COLOR_MIN_CONTRAST)}:1.`,
      colorFields(config)
    ),
    sectionCard(
      'sparkles',
      'Brilhinhos',
      SPARKLES_HINT,
      sparklesMarkup(config, siteColorOf(config, 'about'))
    ),
    sectionCard(
      'seo',
      'SEO',
      'Aparece no Google e quando o link é compartilhado.',
      `${localizedInputs('site.titleTemplate', `${FIELD_LABELS['site.titleTemplate']} (%s = página)`, site.titleTemplate)}
      ${localizedInputs('site.description', FIELD_LABELS['site.description'] ?? '', site.description)}
      ${localizedInputs('site.author.jobTitle', FIELD_LABELS['site.author.jobTitle'] ?? '', site.author.jobTitle)}`
    ),
  ].join('');
}

/** Campo editado → `config`: contato, cor, texto ou bloco de linhas, PT ou EN. `false`: não é campo. */
function applyInput(config: SiteConfig, field: EventTarget | null): boolean {
  if (field instanceof HTMLInputElement && isColorField(field.dataset.siteColor)) {
    setSiteColor(config, field.dataset.siteColor, field.value);
    return true;
  }
  if (field instanceof HTMLInputElement && field.dataset.contactField) {
    setContactField(config, field.dataset.contactField, field.value);
    return true;
  }
  if (
    !(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) ||
    !field.dataset.field
  ) {
    return false;
  }
  const name = field.dataset.field;
  const locale: Locale = name.endsWith('-en') ? 'en' : 'pt';
  const path = locale === 'en' ? name.slice(0, -3) : name;
  // Rótulo do contato (#714) num `site.json` ainda sem o bloco `contact`.
  if (path.startsWith('contact.')) {
    config.contact ??= emptyContact();
  }
  // Rótulo do contato (#714): sem as pontas e em NFC, como o rótulo de site; um EN só de espaços
  // fica vazio e cai no PT (ADR 013).
  const value = /^contact\.\w+Label$/.test(path)
    ? field.value.trim().normalize('NFC')
    : field.value;
  setLocalizedField(config, path, locale, path.endsWith('.lines') ? textToLines(value) : value);
  return true;
}

/** O "Adicionar site" e o aviso do limite de contatos acompanham `contact` (#630). */
function syncAddSite(formEl: HTMLElement, contact: ContactInfo): void {
  const add = formEl.querySelector<HTMLButtonElement>('[data-action="add-site"]');
  if (!add) {
    return;
  }
  const full = contactsFull(contact);
  if (add.disabled === full) {
    return;
  }
  add.disabled = full;
  formEl.querySelector('[data-contacts-limit]')?.remove();
  if (full) {
    add.setAttribute('aria-describedby', CONTACTS_LIMIT_ID);
    add.after(hintElement(contactsLimitHint(CONTACTS_LIMIT_MESSAGE)));
  } else {
    add.removeAttribute('aria-describedby');
  }
}

/** O campo de rótulo do site `index` ganha ou perde o aviso de caracteres (#630). */
function syncSiteLabel(formEl: HTMLElement, field: HTMLInputElement, index: number): void {
  const long = siteLabelLength(field.value) > CONTACT_SITE_LABEL_MAX;
  const hint = formEl.querySelector(`[data-site-label-limit="${index}"]`);
  if (long && !hint) {
    formEl
      .querySelector(`[data-contact-site="${index}"]`)
      ?.after(hintElement(siteLabelLimitHint(index)));
    field.setAttribute('aria-invalid', 'true');
    field.setAttribute('aria-describedby', labelLimitId(index));
  } else if (!long && hint) {
    hint.remove();
    field.removeAttribute('aria-invalid');
    field.removeAttribute('aria-describedby');
  }
}

/**
 * O aviso de caracteres do rótulo `path` (`contact.<campo>Label`, #714), embaixo do par PT/EN, e o
 * `aria-invalid` de cada idioma acima do limite. Lê os campos da tela: vale enquanto se digita e
 * depois de cada desenho.
 */
function syncContactLabel(formEl: HTMLElement, path: string): void {
  const id = `${path}-limit`;
  const inputs = [
    ...formEl.querySelectorAll<HTMLInputElement>(
      `[data-field="${path}"], [data-field="${path}-en"]`
    ),
  ];
  const long = inputs.filter((input) => siteLabelLength(input.value) > CONTACT_SITE_LABEL_MAX);
  const hint = formEl.querySelector(`[data-contact-label-limit="${path}"]`);
  if (long.length && !hint) {
    inputs[0]?.closest('.edit-form__locales')?.after(
      hintElement({
        id,
        attribute: 'data-contact-label-limit',
        value: path,
        text: contactLabelLimitMessage(path),
      })
    );
  } else if (!long.length) {
    hint?.remove();
  }
  for (const input of inputs) {
    if (long.includes(input)) {
      input.setAttribute('aria-invalid', 'true');
      input.setAttribute('aria-describedby', id);
    } else {
      input.removeAttribute('aria-invalid');
      input.removeAttribute('aria-describedby');
    }
  }
}

/** Todos os rótulos do contato (#714), depois de desenhar a tela. */
const syncContactLabels = (formEl: HTMLElement) => {
  for (const field of CONTACT_FIELDS) {
    syncContactLabel(formEl, `contact.${field}Label`);
  }
};

/**
 * Limites do contato enquanto se digita (#630), sem redesenhar a tela (o foco fica no campo): o
 * "Adicionar site" muda quando um Instagram ou o e-mail é preenchido ou esvaziado, e o rótulo de
 * site ganha ou perde o aviso de caracteres. `field` é um campo do contato, já gravado em `config`.
 */
function syncContactLimits(formEl: HTMLElement, config: SiteConfig, field: HTMLInputElement): void {
  const site = /^sites\.(\d+)\.label$/.exec(field.dataset.contactField ?? '');
  if (site) {
    syncSiteLabel(formEl, field, Number(site[1]));
  } else if (config.contact) {
    syncAddSite(formEl, config.contact);
  }
}

/** Onde fica o foco depois de um botão dos brilhinhos redesenhar os controles (#770). */
function sparklesFocusAfter(button: HTMLElement, colors: number): string {
  switch (button.dataset.action) {
    case 'sparkles-preset':
      return `[data-action="sparkles-preset"][data-preset="${button.dataset.preset}"]`;
    case 'sparkles-add-color':
      return `[data-sparkles-color="${colors - 1}"][type="text"]`;
    default:
      // Tirar uma cor ou "Usar o padrão" (que se desliga): o foco vai para "Adicionar cor".
      return '[data-action="sparkles-add-color"]';
  }
}

export async function mountSiteBoard(root: HTMLElement): Promise<void> {
  let config: SiteConfig | null = null;
  /** O `site.json` como está no R2 (carregado ou salvo por esta aba): base da contagem do Salvar. */
  let saved: SiteChangeKeys | null = null;
  /** Versão do `site.json` que esta aba carregou ou salvou por último (#93). */
  let baseVersion: BaseVersion = null;
  let saving = false;
  let savedOnce = false;

  const formEl = requireEl(root, '[data-site-form]');
  const saveBtn = requireEl<HTMLButtonElement>(root, '[data-action="save"]');
  const saveStatus = requireEl(root, '[data-save-status]');

  /**
   * Regiões vivas dos avisos de limite (#596, #630), no markup desde a montagem e fora do formulário,
   * que é redesenhado: um leitor de tela só anuncia uma região que já existia. Recebem o texto dos
   * avisos de cada seção quando eles aparecem, mudam ou somem.
   */
  const liveRegions: [Element | null, string][] = [
    [
      root.querySelector('[data-limit-live="contact"]'),
      '[data-contacts-limit], [data-site-label-limit], [data-contact-label-limit]',
    ],
    [root.querySelector('[data-limit-live="lists"]'), '[data-clients-limit]'],
  ];
  function announceLimits() {
    for (const [region, selector] of liveRegions) {
      const text = [...formEl.querySelectorAll(selector)]
        .map((hint) => hint.textContent ?? '')
        .join(' ');
      if (region && region.textContent !== text) {
        region.textContent = text;
      }
    }
  }

  /** Prévia dos brilhinhos (#770), montada de novo a cada desenho da tela. */
  let preview: SparklesPreview | null = null;
  const aboutColor = () => (config ? siteColorOf(config, 'about') : '');

  function mountPreview() {
    preview?.dispose();
    const box = formEl.querySelector<HTMLElement>('[data-sparkles-preview]');
    preview = box
      ? mountSparklesPreview(box, () => ({
          sparkles: config ? previewSparkles(config) : null,
          fallback: aboutColor(),
        }))
      : null;
  }

  /**
   * Um botão ou interruptor dos brilhinhos mudou o que a seção mostra: redesenha a tela (como as
   * listas), com o foco em `focus`, e a prévia nova solta uma explosão com a configuração nova.
   */
  function rerenderSparkles(focus?: string) {
    rerender(focus);
    preview?.refresh();
  }

  function sync() {
    syncSaveControls(saveBtn, saveStatus, {
      changes: config && saved ? siteChangeCount(saved, config) : 0,
      saving,
      loaded: config !== null,
      retryPending: 'none',
      savedOnce,
    });
  }

  /** Lista mudou: redesenha, recalcula o Salvar e põe o foco no campo `focus`, se houver. */
  function rerender(focus?: string) {
    if (config) {
      formEl.innerHTML = siteFormMarkup(config);
      syncContactLabels(formEl);
      announceLimits();
      mountPreview();
    }
    sync();
    if (focus) {
      formEl.querySelector<HTMLElement>(focus)?.focus();
    }
  }

  async function load() {
    try {
      const loaded = await fetchSiteConfigFromR2();
      setR2Status(root.querySelector('[data-r2-status]'), true);
      if (!loaded) {
        formEl.innerHTML = `<div class="board__empty">O <code>site.json</code> ainda não foi publicado no R2. Rode <code>npm run db:ingest</code> antes de editar por aqui.</div>`;
        return;
      }
      config = loaded.config;
      saved = siteChangeKeys(loaded.config);
      baseVersion = loaded.version;
      rerender();
    } catch (err) {
      setR2Status(root.querySelector('[data-r2-status]'), false);
      const message = err instanceof Error ? err.message : 'erro de rede';
      formEl.innerHTML = `<div class="board__error">Não foi possível carregar o <code>site.json</code> do R2 (${escapeHtml(message)}). <button type="button" class="board__btn" data-action="retry">Tentar de novo</button></div>`;
    }
  }

  async function save() {
    if (!config || saving) {
      return;
    }
    const blocker = siteSaveBlocker(config);
    if (blocker) {
      showToast(root, blocker, 'error', 5000);
      return;
    }
    saving = true;
    sync();
    try {
      // Cópia do que vai ao R2: o que for digitado durante o PUT continua contando como alteração.
      const next = configToSave(config, new Date().toISOString().slice(0, 10));
      try {
        baseVersion = await putSiteConfig(next, baseVersion);
      } catch (err) {
        showToast(root, putErrorMessage(err), 'error', 5000);
        return;
      }
      saved = siteChangeKeys(next);
      savedOnce = true;
      if (config) {
        config.updatedAt = next.updatedAt;
      }
      showToast(root, SAVED_TOAST, 'success');
    } finally {
      saving = false;
      sync();
    }
  }

  /** Botões das listas e da trajetória; cada um recebe o `config` carregado e o botão clicado. */
  const editActions = new Map<string, (doc: SiteConfig, button: HTMLElement) => void>([
    [
      'add-job',
      (doc) => {
        doc.about.trajectory.push({ title: '', period: '', role: null });
        rerender(`[data-field="about.trajectory.${doc.about.trajectory.length - 1}.title"]`);
      },
    ],
    [
      'add-item',
      (doc, button) => {
        const field = button.dataset.list;
        if (isListField(field)) {
          const list = getAt(doc, field) as LocalizedText[];
          if (field === 'about.clients' && list.length >= ABOUT_CLIENTS_MAX) {
            return;
          }
          list.push('');
          rerender(`[data-field="${field}.${list.length - 1}"]`);
        }
      },
    ],
    [
      'remove-item',
      (doc, button) => {
        if (isListField(button.dataset.list)) {
          (getAt(doc, button.dataset.list) as LocalizedText[]).splice(
            Number(button.dataset.index),
            1
          );
          rerender();
        }
      },
    ],
    [
      'remove-job',
      (doc, button) => {
        const index = Number(button.dataset.index);
        const job = doc.about.trajectory[index];
        const title = job ? storedText(job.title, 'pt') : '';
        if (job && window.confirm(`Remover o cargo “${title || index + 1}”?`)) {
          doc.about.trajectory.splice(index, 1);
          rerender();
        }
      },
    ],
    [
      'color-default',
      (doc, button) => {
        const field = button.dataset.color;
        if (isColorField(field)) {
          setSiteColor(doc, field, '');
          rerender(`[data-site-color="${field}"][type="text"]`);
        }
      },
    ],
    [
      'tray-from',
      (doc, button) => {
        const key = button.dataset.color;
        if (isColorField(key) && key !== 'colagensTray') {
          setSiteColor(doc, 'colagensTray', siteColorOf(doc, key));
          rerender(`[data-action="tray-from"][data-color="${key}"]`);
        }
      },
    ],
  ]);

  // Brilhinhos (#770): botões e campos da seção, antes dos ouvintes gerais (que os ignoram).
  root.addEventListener('click', (event) => {
    const target = (event.target as HTMLElement).closest<HTMLElement>('[data-action^="sparkles-"]');
    if (config && target && applySparklesAction(config, target, aboutColor())) {
      rerenderSparkles(sparklesFocusAfter(target, config.sparkles?.colors?.length ?? 1));
    }
  });
  root.addEventListener('input', (event) => {
    const change = config ? applySparklesInput(config, event.target, aboutColor()) : false;
    if (!config || !change) {
      return;
    }
    const input = event.target as HTMLInputElement;
    if (change === 'structure') {
      rerenderSparkles(`[data-sparkles-field="${input.dataset.sparklesField}"]`);
      return;
    }
    syncSparklesControls(formEl, config, aboutColor(), input);
    preview?.refresh();
    sync();
  });

  root.addEventListener('click', (event) => {
    const target = (event.target as HTMLElement).closest('[data-action]');
    if (!(target instanceof HTMLElement)) {
      return;
    }
    const action = target.dataset.action;
    if (action === 'retry') {
      void load();
      return;
    }
    if (action === 'save') {
      void save();
      return;
    }
    if (!config) {
      return;
    }
    const edit = action ? editActions.get(action) : undefined;
    if (edit) {
      edit(config, target);
      return;
    }
    // Sites do contato (#266).
    const focusField = applyContactAction(config, action, Number(target.dataset.index));
    if (focusField !== false) {
      rerender(focusField ? `[data-contact-field="${focusField}"]` : undefined);
    }
  });

  root.addEventListener('input', (event) => {
    if (config && applyInput(config, event.target)) {
      const label = /^contact\.\w+Label/.exec((event.target as HTMLElement).dataset.field ?? '');
      const colorField = (event.target as HTMLElement).dataset.siteColor;
      if (isColorField(colorField)) {
        syncColorField(formEl, config, colorField, event.target as HTMLInputElement);
      } else if (event.target instanceof HTMLInputElement && event.target.dataset.contactField) {
        syncContactLimits(formEl, config, event.target);
        announceLimits();
      } else if (label) {
        syncContactLabel(formEl, label[0]);
        announceLimits();
      }
      sync();
    }
  });

  // Depois do ouvinte acima, que já gravou a cor: os brilhinhos sem lista de cores seguem a cor do
  // About (#770).
  root.addEventListener('input', (event) => {
    if (config && (event.target as HTMLElement).dataset.siteColor === 'about') {
      syncSparklesFallback(formEl, config, aboutColor());
      preview?.refresh();
    }
  });

  sync();
  await load();
}
