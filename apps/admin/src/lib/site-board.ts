import {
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

/**
 * Tela "Sobre e contato" (#130): os campos traduzíveis do `site.json`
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

/** Mensagem do 409 nesta tela: o `STALE_DOCUMENT_ERROR` das boards fala de "lista". */
export const SITE_STALE_ERROR = 'O site.json mudou em outra aba. Recarregue antes de salvar.';

/** Rótulo de cada campo, para a mensagem de campo obrigatório. */
const FIELD_LABELS: Record<string, string> = {
  'site.titleTemplate': 'Modelo do título',
  'site.description': 'Descrição',
  'site.author.jobTitle': 'Cargo da autora',
};

/** `ZodError` → "Preencha …" com o rótulo do campo, quando é um campo conhecido. */
export function saveErrorMessage(err: unknown): string {
  const issue = (err as { issues?: { path?: (string | number)[] }[] }).issues?.[0];
  if (issue?.path) {
    const path = issue.path.filter((key) => key !== 'pt' && key !== 'en').join('.');
    return `Preencha o PT de “${FIELD_LABELS[path] ?? path}”.`;
  }
  return err instanceof Error ? err.message : 'Falha ao salvar.';
}

function jobFields(job: SiteConfig['about']['trajectory'][number], index: number): string {
  const base = `about.trajectory.${index}`;
  return `<fieldset class="site-form__group" data-job="${index}">
      <legend>Cargo ${index + 1}</legend>
      ${localizedInputs(`${base}.title`, 'Empresa / título', job.title)}
      ${localizedInputs(`${base}.period`, 'Período', job.period)}
      ${localizedInputs(`${base}.role`, 'Função', job.role ?? '')}
      <button type="button" class="board__btn board__btn--danger" data-action="remove-job" data-index="${index}">Remover cargo</button>
    </fieldset>`;
}

function renderForm(config: SiteConfig): string {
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
  const lists = (Object.keys(LIST_FIELDS) as ListField[])
    .map((field) => {
      const label = LIST_FIELDS[field];
      const items = (getAt(config, field) as LocalizedText[])
        .map(
          (item, i) => `<div class="site-form__item" data-list-item="${field}">
          ${localizedInputs(`${field}.${i}`, `${label} ${i + 1}`, item)}
          <button type="button" class="board__btn board__btn--danger" data-action="remove-item" data-list="${field}" data-index="${i}" aria-label="Remover ${label.toLowerCase()} ${i + 1}">Remover</button>
        </div>`
        )
        .join('');
      return `<h3>${field === 'about.clients' ? 'Clientes' : 'Branding'}</h3>
      ${items}
      <button type="button" class="board__btn" data-action="add-item" data-list="${field}">Adicionar ${label.toLowerCase()}</button>`;
    })
    .join('');

  return `<section class="site-form__section" data-section="manifesto">
      <h2>Manifesto</h2>
      <p class="inspector__hint">Uma linha do site por linha. O inglês pode quebrar as linhas de outro jeito.</p>
      ${manifesto}
    </section>
    <section class="site-form__section" data-section="trajectory">
      <h2>Trajetória</h2>
      ${about.trajectory.map(jobFields).join('')}
      <button type="button" class="board__btn" data-action="add-job">Adicionar cargo</button>
    </section>
    <section class="site-form__section" data-section="lists">
      <h2>Clientes e branding</h2>
      ${lists}
    </section>
    <section class="site-form__section" data-section="footer">
      <h2>Rodapé</h2>
      ${localizedInputs('about.footer.location', 'Local', about.footer.location)}
      ${localizedInputs('about.footer.role', 'Função', about.footer.role)}
    </section>
    <section class="site-form__section" data-section="seo">
      <h2>SEO</h2>
      ${localizedInputs('site.titleTemplate', `${FIELD_LABELS['site.titleTemplate']} (%s = página)`, site.titleTemplate)}
      ${localizedInputs('site.description', FIELD_LABELS['site.description'] ?? '', site.description)}
      ${localizedInputs('site.author.jobTitle', FIELD_LABELS['site.author.jobTitle'] ?? '', site.author.jobTitle)}
    </section>`;
}

export async function mountSiteBoard(root: HTMLElement): Promise<void> {
  let config: SiteConfig | null = null;
  /** Versão do `site.json` que esta aba carregou ou salvou por último (#93). */
  let baseVersion: BaseVersion = null;
  let dirty = false;
  let saving = false;
  /** Conta as edições: uma feita durante o PUT mantém o Salvar ligado. */
  let revision = 0;

  const form = root.querySelector('[data-site-form]');
  if (!(form instanceof HTMLElement)) {
    throw new Error('Missing [data-site-form]');
  }
  const formEl: HTMLElement = form;
  const saveBtn = root.querySelector('[data-action="save"]');

  function syncControls() {
    if (saveBtn instanceof HTMLButtonElement) {
      saveBtn.disabled = saving || !dirty || config === null;
    }
  }

  function markDirty(next = true) {
    dirty = next;
    if (next) {
      revision += 1;
    }
    syncControls();
  }

  function render() {
    if (!config) {
      return;
    }
    formEl.innerHTML = renderForm(config);
  }

  async function load() {
    try {
      const loaded = await fetchSiteConfigFromR2();
      if (!loaded) {
        formEl.innerHTML = `<div class="board__empty">O <code>site.json</code> ainda não foi publicado no R2. Rode <code>npm run db:ingest</code> antes de editar por aqui.</div>`;
        return;
      }
      config = loaded.config;
      baseVersion = loaded.version;
      render();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'erro de rede';
      formEl.innerHTML = `<div class="board__error">Não foi possível carregar o <code>site.json</code> do R2 (${escapeHtml(message)}). <button type="button" data-action="retry">Tentar de novo</button></div>`;
    }
  }

  async function save() {
    if (!config || saving) {
      return;
    }
    saving = true;
    syncControls();
    const savedRevision = revision;
    try {
      const next: SiteConfig = structuredClone({
        ...config,
        updatedAt: new Date().toISOString().slice(0, 10),
        about: {
          ...config.about,
          clients: withoutBlankItems(config.about.clients),
          branding: withoutBlankItems(config.about.branding),
        },
      });
      let version: BaseVersion;
      try {
        version = await putSiteConfig(next, baseVersion);
      } catch (err) {
        const message =
          err instanceof AdminApiError
            ? err.status === 409
              ? SITE_STALE_ERROR
              : err.message
            : saveErrorMessage(err);
        showToast(root, message, 5000);
        return;
      }
      baseVersion = version;
      config.updatedAt = next.updatedAt;
      // O que foi digitado durante o PUT não está no R2: o Salvar continua ligado.
      if (revision === savedRevision) {
        markDirty(false);
      }
      showToast(root, SAVED_TOAST);
    } finally {
      saving = false;
      syncControls();
    }
  }

  root.addEventListener('click', async (event) => {
    const target = (event.target as HTMLElement).closest('[data-action]');
    if (!(target instanceof HTMLElement)) {
      return;
    }
    const action = target.dataset.action;
    if (action === 'retry') {
      await load();
      return;
    }
    if (action === 'save') {
      await save();
      return;
    }
    if (!config) {
      return;
    }
    if (action === 'add-job') {
      config.about.trajectory.push({ title: '', period: '', role: null });
      markDirty();
      render();
      formEl
        .querySelector<HTMLInputElement>(
          `[data-field="about.trajectory.${config.about.trajectory.length - 1}.title"]`
        )
        ?.focus();
      return;
    }
    if (action === 'add-item' && isListField(target.dataset.list)) {
      const field = target.dataset.list;
      const list = getAt(config, field) as LocalizedText[];
      list.push('');
      markDirty();
      render();
      formEl.querySelector<HTMLInputElement>(`[data-field="${field}.${list.length - 1}"]`)?.focus();
      return;
    }
    if (action === 'remove-item' && isListField(target.dataset.list)) {
      const list = getAt(config, target.dataset.list) as LocalizedText[];
      list.splice(Number(target.dataset.index), 1);
      markDirty();
      render();
      return;
    }
    if (action === 'remove-job') {
      const index = Number(target.dataset.index);
      const job = config.about.trajectory[index];
      const title = job ? storedText(job.title, 'pt') : '';
      if (!job || !window.confirm(`Remover o cargo “${title || index + 1}”?`)) {
        return;
      }
      config.about.trajectory.splice(index, 1);
      markDirty();
      render();
    }
  });

  root.addEventListener('input', (event) => {
    const field = event.target;
    if (
      !config ||
      !(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) ||
      !field.dataset.field
    ) {
      return;
    }
    const name = field.dataset.field;
    const locale: Locale = name.endsWith('-en') ? 'en' : 'pt';
    const path = locale === 'en' ? name.slice(0, -3) : name;
    if (path.endsWith('.lines')) {
      setLocalizedField(config, path, locale, textToLines(field.value));
    } else {
      setLocalizedField(config, path, locale, field.value);
    }
    markDirty();
  });

  syncControls();
  await load();
  syncControls();
}
