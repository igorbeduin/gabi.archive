import {
  ABOUT_CLIENTS_MAX,
  type ContactInfo,
  isLocalizedObject,
  type Locale,
  type LocalizedLines,
  type LocalizedText,
  type SiteConfig,
  setLocalized,
} from '@gabi/catalog';
import { AdminApiError, type BaseVersion, fetchSiteConfigFromR2, putSiteConfig } from './admin-api';
import {
  escapeHtml,
  localizedInputs,
  localizedTextareas,
  SAVED_TOAST,
  showToast,
  storedText,
} from './board-ui';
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
 * O que impede o save antes de gravar: clientes acima do limite (#596), sem contar a linha deixada
 * vazia, que o save não grava (`configToSave`).
 */
export function siteSaveBlocker(config: SiteConfig): string | null {
  return withoutBlankItems(config.about.clients).length > ABOUT_CLIENTS_MAX
    ? CLIENTS_LIMIT_MESSAGE
    : null;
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

/** O documento que vai ao R2: sem as linhas deixadas vazias nas listas e nos sites. */
export function configToSave(config: SiteConfig, updatedAt: string): SiteConfig {
  return structuredClone({
    ...config,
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
 * `remove-site` tira a linha `index`. Outra ação: `false`, nada mudou.
 */
export function applyContactAction(
  config: SiteConfig,
  action: string | undefined,
  index: number
): string | null | false {
  if (action === 'add-site') {
    config.contact ??= emptyContact();
    config.contact.sites.push({ label: '', url: '' });
    return `sites.${config.contact.sites.length - 1}.label`;
  }
  if (action === 'remove-site') {
    config.contact?.sites.splice(index, 1);
    return null;
  }
  return false;
}

const CONTACT_FIELDS = ['email', 'instagram', 'studioInstagram', 'archiveInstagram'] as const;
type ContactField = (typeof CONTACT_FIELDS)[number];

/**
 * Grava um campo do contato. `name` é `email`, `instagram`, `studioInstagram`,
 * `archiveInstagram` ou `sites.<i>.label` / `sites.<i>.url`. O texto vai sem espaços nas pontas.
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
    site[match[2] as 'label' | 'url'] = text;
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
 * Botão "Tirar" de uma linha: o X, com o que sai no `aria-label` (escapado). `attrs` é markup
 * confiável, montado aqui com constantes e índices, nunca texto do banco.
 */
function removeButton(attrs: string, label: string): string {
  return `<button type="button" class="board__btn board__btn--icon" ${attrs} aria-label="${escapeHtml(label)}"><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false"><path d="M6 6l12 12M18 6 6 18" /></svg></button>`;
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

function contactInput(
  name: string,
  label: string,
  value: string,
  type: 'text' | 'url' | 'email' = 'text'
): string {
  return `<label class="edit-form__label"><span>${escapeHtml(label)}</span>
        <input type="${type}" data-contact-field="${escapeHtml(name)}" value="${escapeHtml(value)}" />
      </label>`;
}

function contactFields(contact: ContactInfo): string {
  const sites = contact.sites
    .map(
      (site, i) => `<div class="site-form__item" data-contact-site="${i}">
          ${contactInput(`sites.${i}.label`, `Site ${i + 1}: rótulo`, site.label)}
          ${contactInput(`sites.${i}.url`, `Site ${i + 1}: link`, site.url, 'url')}
          ${removeButton(`data-action="remove-site" data-index="${i}"`, `Tirar site ${i + 1}`)}
        </div>`
    )
    .join('');
  return `${contactInput('email', FIELD_LABELS['contact.email'] ?? '', contact.email, 'email')}
      ${contactInput('instagram', `${FIELD_LABELS['contact.instagram']} (https://instagram.com/…)`, contact.instagram, 'url')}
      ${contactInput('archiveInstagram', `${FIELD_LABELS['contact.archiveInstagram']} (https://instagram.com/…)`, contact.archiveInstagram, 'url')}
      ${contactInput('studioInstagram', `${FIELD_LABELS['contact.studioInstagram']} (https://instagram.com/…)`, contact.studioInstagram, 'url')}
      <h3>Outros sites</h3>
      ${sites}
      <button type="button" class="board__btn" data-action="add-site">Adicionar site</button>`;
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
        full
          ? `<p class="edit-form__hint" id="site-clients-limit" data-clients-limit>${escapeHtml(CLIENTS_LIMIT_MESSAGE)}</p>`
          : ''
      }`;
    })
    .join('');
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
      'Os links da página /contato, nesta ordem: Instagrams, sites e e-mail. Campo vazio não aparece; sem telefone.',
      contactFields(config.contact ?? emptyContact())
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

/** Campo editado → `config`: contato, texto ou bloco de linhas, PT ou EN. `false`: não é campo. */
function applyInput(config: SiteConfig, field: EventTarget | null): boolean {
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
  setLocalizedField(
    config,
    path,
    locale,
    path.endsWith('.lines') ? textToLines(field.value) : field.value
  );
  return true;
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
  ]);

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
      sync();
    }
  });

  sync();
  await load();
}
