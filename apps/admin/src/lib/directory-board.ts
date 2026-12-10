import {
  crossDirectorySlugConflicts,
  DB_DOCUMENT,
  DIRECTORY_YEAR_MAX,
  DIRECTORY_YEAR_MIN,
  type DirectoryItem,
  type DirectoryManifest,
  directorySlugs,
  isHexColor,
  parseDirectoryManifest,
  parseDirectoryYearInput,
  parseHexColorInput,
  parseShowcaseCase,
  resolveMediaImageUrl,
  type ShowcaseCase,
  type ShowcaseMediaItem,
  setLocalized,
  slugify,
} from '@gabi/catalog';
import { httpDbReader } from '@gabi/catalog/fetch';
// Imports relativos, como o `colagens-board.ts`: o teste unitário importa o markup daqui.
import {
  AdminApiError,
  assertUnchanged,
  type BaseVersion,
  type CatalogName,
  deleteShowcase,
  fetchCatalogFromR2,
  fetchShowcaseFromR2,
  freshDbFetch,
  pruneMedia,
  putCatalog,
  putShowcase,
  reindexDatabase,
  uploadMedia,
} from './admin-api';
import {
  bindAdminDialog,
  DIALOG_STEP_BUTTONS,
  dialogHeadMarkup,
  dialogNavMarkup,
  dialogOrderMarkup,
} from './admin-dialog';
import {
  escapeHtml,
  leftoverMediaToast,
  SAVED_TOAST,
  showToast,
  storedText,
  syncCount,
  type ToastState,
  uniqueId,
} from './board-ui';
import {
  readStoredCaseDeletes,
  type StoredCaseDelete,
  updateStoredCaseDeletes,
} from './case-delete-store';
import {
  countListChanges,
  type DataTableColumn,
  dataTableMarkup,
  type OrderedList,
  pieceCellMarkup,
  positionLabel,
} from './data-table';
import { DIRECTORY_GUIDE, isPendingHover, NEW_PROJECT_TITLE } from './directory-guide';
import {
  type InvalidCase,
  invalidCaseReason,
  invalidCasesNotice,
  isCleanSave,
  partialSaveMessage,
  writeDirectoryCases,
} from './directory-save';
import { documentVersion, STALE_DOCUMENT_ERROR } from './document-version';
import { type Guide, mountGuide } from './guide-ui';
import { createMediaJanitor } from './media-janitor';
import {
  extFromFile,
  mediaTypeFromFile,
  readImageSize,
  versionedObjectKey,
  versionedObjectStem,
} from './media-keys';
import {
  editPageItems,
  editTextBlock,
  isTextBlockField,
  mediaThumbMarkup,
  newShowcaseMedia,
  pageItemsLabel,
  projectPageMarkup,
} from './showcase-items';
import { encodeWebp, uploadStill } from './still-upload';
import {
  bindBrokenImageFallback,
  focusRow,
  lockFileInputs,
  moveInDialog,
  type RetryPending,
  refocusFileField,
  refreshRow,
  requireEl,
  rowAfterRemoval,
  setR2Status,
  stepInDialog,
  syncSaveControls,
  withUploadIndicator,
} from './table-board';
import { bindTextColorPicker, unbindTextColorPicker } from './text-color-picker';

/**
 * Quadro de Branding e Trabalhos (#412): tabela na largura toda e edição do projeto num modal, no
 * padrão do Acervo (#379). No modal, o fundo de hover, os títulos e o slug em cima e, na largura
 * toda, a lista "Página do projeto" (mídias e textos na ordem da página). O modal só edita o
 * estado local; o Salvar do cabeçalho grava manifesto e cases no R2, como antes.
 */

export const DIRECTORY_COLUMNS: readonly DataTableColumn[] = [
  { label: 'Nº', className: 'data-table__num' },
  { label: 'Projeto' },
  { label: 'Página do projeto' },
  { label: 'Título em inglês' },
];

/** Id do título do modal (o `labelledby` do `AdminDialog` no `DirectoryBoard.astro`). */
export const DIRECTORY_DIALOG_TITLE_ID = 'directory-dialog-title';

/** O seletor de cor não fica vazio (#720): sem cor, ele mostra a letra escura do site. */
const TEXT_COLOR_PICKER_EMPTY = '#1a1a1a';

/**
 * Amostra da cor da fonte (#720): o título na cor do case por cima do fundo de hover, como na lista
 * do site; sem cor, letra escura com contorno branco, o halo do site. Só um hex validado vira
 * `style`. O contraste é medido pelo seletor (#764), só como aviso: não bloqueia o salvamento.
 */
function textColorSampleMarkup(item: DirectoryItem): string {
  const style = isHexColor(item.textColor) ? ` style="color: ${item.textColor}"` : '';
  return `<span class="text-sample" data-text-sample aria-hidden="true"${style}>${escapeHtml(item.title || item.slug)}</span>`;
}

/**
 * Seletor de cor da fonte (#764), na largura toda do modal: à esquerda a prévia grande (a mídia de
 * hover, posta pelo `bindTextColorPicker` com CORS, e o título na cor do case por cima) e, embaixo
 * dela, o envio do fundo de hover; à direita o seletor e o hex de #720, o contraste medido e o
 * conta-gotas. Só a URL da mídia, escapada, vai no markup.
 */
function textColorPickerMarkup(item: DirectoryItem): string {
  const pending = isPendingHover(item);
  let url = '';
  if (!pending) {
    try {
      url = resolveMediaImageUrl(item.hover.key);
    } catch {
      // Chave fora do padrão: a prévia fica sem mídia e o contraste, indisponível.
    }
  }
  const kind = /\.(mp4|webm)$/i.test(item.hover.key) ? 'video' : 'image';
  return [
    '<div class="color-picker" data-color-picker>',
    '<div class="dialog-form">',
    `<div class="color-picker__stage" data-color-stage data-media-url="${escapeHtml(url)}" data-media-kind="${kind}">`,
    pending ? '<div class="board__media-empty">Envie o fundo de hover para ver a prévia</div>' : '',
    `${textColorSampleMarkup(item)}</div>`,
    // O que a prévia mostra, para o leitor de tela (a mídia e a amostra são `aria-hidden`).
    '<p class="visually-hidden" data-stage-state></p>',
    // O envio do fundo fica embaixo da prévia grande, que é a única imagem dele no modal (#764).
    '<p class="edit-form__hint">Fundo de hover: o visual que aparece ao passar o mouse na listagem.</p>',
    `<label class="edit-form__label">${pending ? 'Enviar' : 'Trocar'} fundo de hover`,
    '<input type="file" accept="image/jpeg,image/png,image/webp,image/avif,image/gif,video/mp4,video/webm" data-field="hover-file" /></label>',
    '</div><div class="dialog-form">',
    // Cor da fonte (#720): o seletor e o hex mostram a mesma cor; o hex vazio é "sem cor".
    '<label class="edit-form__label">Cor da fonte no hover<span class="color-field">',
    `<input type="color" data-field="text-color-picker" value="${escapeHtml(item.textColor ?? TEXT_COLOR_PICKER_EMPTY)}" />`,
    `<input type="text" maxlength="7" autocomplete="off" spellcheck="false" data-field="text-color" value="${escapeHtml(item.textColor ?? '')}" placeholder="Sem cor" aria-label="Cor da fonte no hover (hex)" aria-describedby="directory-text-color-hint" /></span></label>`,
    '<p class="edit-form__hint" id="directory-text-color-hint">Cor dos títulos, números, anos e linhas da lista enquanto o fundo deste projeto aparece. Vazio: letra preta com halo branco.</p>',
    // O texto visível muda na hora; o anúncio vai para a região viva escondida, com espera (#764).
    '<p class="color-picker__contrast" data-contrast></p>',
    '<p class="visually-hidden" data-contrast-live role="status" aria-live="polite" aria-atomic="true"></p>',
    '<button type="button" class="board__btn color-picker__dropper" data-action="eyedropper" hidden>Conta-gotas</button>',
    '<p class="edit-form__hint" data-pick-hint hidden></p>',
    '</div></div>',
  ].join('');
}

function hoverMarkup(item: DirectoryItem, emptyLabel: string): string {
  return isPendingHover(item)
    ? `<div class="board__media-empty">${escapeHtml(emptyLabel)}</div>`
    : mediaThumbMarkup(item.hover.key, item.title || item.slug);
}

/** Case de um projeto que ainda não tem documento no R2. */
export function emptyCase(item: DirectoryItem): ShowcaseCase {
  return {
    title: item.title || item.slug,
    slug: item.slug,
    category: item.category,
    description: '',
    media: [],
    videoPreview: isPendingHover(item) ? undefined : item.hover.key,
  };
}

/** Linha da tabela: Nº, Projeto (hover, título e endereço), Página do projeto e Título em inglês. */
export function directoryRowMarkup(
  item: DirectoryItem,
  showcase: ShowcaseCase,
  position: number,
  selected: boolean
): string {
  const english = storedText(showcase.title, 'en');
  return [
    `<tr class="data-table__row${selected ? ' is-selected' : ''}" data-item="${escapeHtml(item.id)}">`,
    `<td class="data-table__num">${position}</td>`,
    pieceCellMarkup(
      item.id,
      item.title || item.slug,
      hoverMarkup(item, 'Sem hover'),
      'wide',
      `/showcase/${item.slug}`
    ),
    `<td>${escapeHtml(pageItemsLabel(showcase.media))}</td>`,
    `<td${english ? '' : ' class="data-table__none"'}>${english ? 'Feito' : 'Usa o PT'}</td>`,
    '</tr>',
  ].join('');
}

/**
 * Modal do projeto: posição, ↑ ↓ e Apagar; os títulos PT/EN, o ano e o slug; o seletor de cor da
 * fonte com a prévia grande e o envio do fundo de hover (#764); embaixo, na largura toda, a
 * "Página do projeto".
 */
export function directoryDialogMarkup(
  item: DirectoryItem,
  showcase: ShowcaseCase,
  order: readonly string[],
  publicUrl: string
): string {
  const title = item.title || item.slug;
  return [
    '<form class="dialog-form" data-dialog-form>',
    dialogHeadMarkup(DIRECTORY_DIALOG_TITLE_ID, title),
    dialogOrderMarkup(positionLabel(order, item.id), 'Apagar projeto'),
    // Sem miniatura no topo (#764): o fundo de hover aparece só na prévia grande do seletor de cor.
    '<div class="project-dialog__top"><div class="dialog-form"><div class="edit-form__locales">',
    '<label class="edit-form__label"><span>Título <span class="edit-form__locale">PT</span></span>',
    `<input type="text" data-field="title" value="${escapeHtml(item.title)}" /></label>`,
    '<label class="edit-form__label"><span>Título <span class="edit-form__locale">EN</span></span>',
    `<input type="text" data-field="title-en" value="${escapeHtml(storedText(showcase.title, 'en'))}" placeholder="Usa o título PT" /></label></div>`,
    '<p class="edit-form__hint">O EN vale para a página do projeto; a listagem usa o título PT.</p>',
    // Ano (#721): texto com teclado numérico, não `type="number"` (que aceita "2e3" e esvazia o
    // valor inválido sem avisar); o schema confere a faixa ao digitar e ao salvar.
    '<label class="edit-form__label">Ano',
    `<input type="text" inputmode="numeric" maxlength="4" autocomplete="off" data-field="year" value="${escapeHtml(String(item.year ?? ''))}" placeholder="Sem ano" aria-describedby="directory-year-hint" /></label>`,
    '<p class="edit-form__hint" id="directory-year-hint">Aparece à direita do título nas listas do site. Vazio: sem ano.</p>',
    '<label class="edit-form__label">Endereço da página (slug)',
    `<input type="text" data-field="slug" value="${escapeHtml(item.slug)}" /></label>`,
    // Nova aba (#381): o guia "Publicar um trabalho novo" termina aqui e continua no admin.
    `<a class="dialog-form__link" href="${escapeHtml(publicUrl)}" data-public-link target="_blank" rel="noopener noreferrer">Ver no site<span class="visually-hidden"> (abre em nova aba)</span></a>`,
    '</div></div>',
    textColorPickerMarkup(item),
    projectPageMarkup(showcase.media, title, item.slug),
    dialogNavMarkup(DIALOG_STEP_BUTTONS),
    '</form>',
  ].join('');
}

type Action = () => void | Promise<void>;

export async function mountDirectoryBoard(root: HTMLElement): Promise<void> {
  const category = (root.dataset.category === 'trabalhos' ? 'trabalhos' : 'branding') as
    | 'branding'
    | 'trabalhos';
  const catalogName = category as CatalogName;
  // Branding e Trabalhos dividem `showcase/<slug>.json`: um slug não pode
  // existir nas duas listagens (#61).
  const otherCategory = category === 'branding' ? 'trabalhos' : 'branding';
  const otherLabel = otherCategory === 'branding' ? 'Branding' : 'Trabalhos';
  let otherSlugs = new Set<string>();

  let manifest: DirectoryManifest | null = null;
  // Loaded from R2 with the manifest (no build-time copy): a case missing here
  // would be saved back as an empty one.
  let cases: Record<string, ShowcaseCase> = {};
  /** O que o R2 tinha na carga ou no último save: a base da contagem de alterações. */
  let baseline: OrderedList | null = null;
  /**
   * Versões que esta aba carregou ou salvou por último (#93): o manifesto e
   * cada case, pelo slug no R2. Slug sem entrada = case que não existia.
   */
  let manifestVersion: BaseVersion = null;
  let caseVersions = new Map<string, BaseVersion>();
  /** Projeto aberto no modal. */
  let selectedId: string | null = null;
  /** Linha que abriu o modal: o foco volta para ela ao fechar. */
  let openerId: string | null = null;
  let search = '';
  let saving = false;
  /**
   * Sobe no começo e no fim de cada save (#590): uma releitura do case que começou antes (ou
   * durante) um save não volta o `caseVersions` para a versão de antes dele.
   */
  let saveEpoch = 0;
  let savedOnce = false;
  /**
   * O que o último save deixou para o próximo refazer; o Salvar fica ligado mesmo sem alteração
   * contada: case inválido carregado vazio (#215), save parcial, índice ou arquivos antigos.
   */
  let retryPending: RetryPending = 'none';
  /**
   * Cases que o próximo save tira do bucket: slug → id do projeto que saiu dele trocando o
   * slug (#462), ou null quando o projeto foi apagado. O que um save deixa para o próximo também
   * fica no navegador (#590, `case-delete-store`) e volta para cá ao carregar.
   */
  const pendingCaseDeletes = new Map<string, string | null>();
  const janitor = createMediaJanitor(pruneMedia);
  /** Guia "Publicar um trabalho novo" (#381); montado no fim, depois do que o `snapshot` lê. */
  let guide: Guide | null = null;
  /** A última carga do catálogo falhou (o guia diz isso em vez de "carregando"). */
  let loadFailed = false;

  function mediaState(current: DirectoryManifest) {
    return { directories: { [category]: current }, cases: Object.values(cases) };
  }

  const listEl = requireEl(root, '[data-list]');
  const dialogBodyEl = requireEl(root, '[data-dialog-body]');
  // Fechar o modal (Esc, X, Concluir ou fundo) devolve o foco à linha que o abriu.
  const dialog = bindAdminDialog(
    requireEl<HTMLDialogElement>(root, '[data-project-dialog]'),
    () => {
      const back = openerId;
      selectedId = null;
      openerId = null;
      dialogBodyEl.innerHTML = '';
      // Solta a mídia da prévia e desliga o observador do modal fechado (#764).
      unbindTextColorPicker(dialogBodyEl);
      renderList();
      focusRow(listEl, back);
      guide?.sync();
    }
  );
  const saveBtn = requireEl<HTMLButtonElement>(root, '[data-action="save"]');
  const newBtn = requireEl<HTMLButtonElement>(root, '[data-action="new"]');
  const saveStatus = requireEl(root, '[data-save-status]');
  const countEl = root.querySelector('[data-total-count]');
  const r2StatusEl = root.querySelector('[data-r2-status]');
  const loadNoticeEl = root.querySelector('[data-load-notice]');
  const searchInput = root.querySelector('[data-search-input]');

  const toast = (message: string, state: ToastState, durationMs?: number) =>
    showToast(root, message, state, durationMs);

  /** Cases inválidos que a board carregou vazios e ainda não regravou (#215). */
  let invalidCases: InvalidCase[] = [];

  /** Aviso fixo dos cases inválidos que a board carregou vazios (#215). */
  function renderLoadNotice(invalid: InvalidCase[]) {
    invalidCases = invalid;
    if (!(loadNoticeEl instanceof HTMLElement)) {
      return;
    }
    // textContent: slug e motivo vêm do bucket.
    loadNoticeEl.textContent = invalidCasesNotice(invalid);
    loadNoticeEl.hidden = invalid.length === 0;
  }

  function caseFor(item: DirectoryItem): ShowcaseCase {
    const current = cases[item.slug] || cases[item.id];
    if (current) {
      return current;
    }
    const created = emptyCase(item);
    cases[item.slug] = created;
    return created;
  }

  /**
   * Cada projeto com o case dele (sem criar o case que falta): o que a contagem compara. `source`
   * são os cases da aba, ou as cópias que o save grava (#491).
   */
  function snapshot(
    current: DirectoryManifest,
    source: Readonly<Record<string, ShowcaseCase>> = cases
  ): OrderedList {
    const items: Record<string, string> = {};
    for (const id of current.order) {
      const item = current.items[id];
      if (item) {
        items[id] = JSON.stringify([item, source[item.slug] || source[item.id] || emptyCase(item)]);
      }
    }
    return { order: [...current.order], items };
  }

  function changeCount(): number {
    return manifest && baseline ? countListChanges(baseline, snapshot(manifest)) : 0;
  }

  function syncSaveState() {
    newBtn.disabled = !manifest;
    lockFileInputs(root, saving);
    syncSaveControls(saveBtn, saveStatus, {
      changes: changeCount(),
      saving,
      loaded: Boolean(manifest),
      retryPending,
      savedOnce,
    });
    guide?.sync();
  }

  function publicHref(path: string): string {
    const origin = (document.body.dataset.publicOrigin || '').replace(/\/+$/, '');
    return origin ? `${origin}${path}` : path;
  }

  function visibleIds(): string[] {
    const current = manifest;
    if (!current) {
      return [];
    }
    const q = search.trim().toLowerCase();
    return current.order.filter((id) => {
      const item = current.items[id];
      if (!item) {
        return false;
      }
      return !q || [item.title, item.slug, item.id].join(' ').toLowerCase().includes(q);
    });
  }

  function renderList() {
    const current = manifest;
    if (!current) {
      return;
    }
    if (countEl) {
      countEl.textContent = String(current.order.length);
    }
    const position = new Map(current.order.map((id, index) => [id, index + 1]));
    const rows = visibleIds()
      .map((id) => rowMarkup(current, id, position.get(id) ?? 0))
      .join('');
    listEl.innerHTML = dataTableMarkup({
      caption: `Projetos de ${category === 'branding' ? 'Branding' : 'Trabalhos'}, na ordem da listagem`,
      columns: DIRECTORY_COLUMNS,
      rows,
      emptyLabel: 'Nenhum projeto aqui.',
    });
  }

  /** A linha do projeto `id`: a mesma na tabela inteira e na troca só da linha aberta (#593). */
  function rowMarkup(current: DirectoryManifest, id: string, position: number): string {
    const item = current.items[id] as DirectoryItem;
    const showcase = cases[item.slug] || cases[item.id] || emptyCase(item);
    return directoryRowMarkup(item, showcase, position, id === selectedId);
  }

  /** Tudo o que depende da lista: tabela e Salvar. */
  function refresh() {
    renderList();
    syncSaveState();
  }

  /** O outro campo de cor e a amostra do modal acompanham a cor salva no item (#720). */
  function syncTextColorFields(item: DirectoryItem, source: HTMLInputElement) {
    const color = item.textColor;
    for (const input of dialogBodyEl.querySelectorAll<HTMLInputElement>(
      '[data-field^="text-color"]'
    )) {
      if (input !== source) {
        input.value = input.type === 'color' ? (color ?? TEXT_COLOR_PICKER_EMPTY) : (color ?? '');
      }
    }
    // A cor do item só chega aqui pelo `parseHexColorInput` (hex validado ou nada).
    const sample = dialogBodyEl.querySelector<HTMLElement>('[data-text-sample]');
    if (color) {
      sample?.style.setProperty('color', color);
    } else {
      sample?.removeAttribute('style');
    }
  }

  /**
   * O `refresh` de quem digita no modal (#593): troca só a linha do projeto aberto, sem recriar
   * os fundos de hover; se a edição o tirou da busca (ou o trouxe de volta), refaz a lista.
   */
  function refreshOpenRow() {
    const current = manifest;
    const id = selectedId;
    const markup =
      current && id && visibleIds().includes(id)
        ? rowMarkup(current, id, current.order.indexOf(id) + 1)
        : null;
    if (!id || !refreshRow(listEl, id, markup)) {
      renderList();
    }
    syncSaveState();
  }

  function renderLoadError() {
    if (countEl) {
      countEl.textContent = '0';
    }
    listEl.innerHTML =
      '<div class="board__error">Não foi possível carregar o catálogo do R2. <button type="button" class="board__btn" data-action="retry">Tentar de novo</button></div>';
    syncSaveState();
  }

  /** Redesenha o modal e devolve o foco ao primeiro elemento de `focus` que existir e aceitar. */
  function renderDialog(...focus: string[]) {
    const item = manifest && selectedId ? manifest.items[selectedId] : null;
    dialogBodyEl.innerHTML =
      item && manifest
        ? directoryDialogMarkup(
            item,
            caseFor(item),
            manifest.order,
            publicHref(`/showcase/${item.slug}`)
          )
        : '';
    lockFileInputs(dialogBodyEl, saving);
    bindTextColorPicker(dialogBodyEl);
    for (const selector of focus) {
      const target = dialogBodyEl.querySelector<HTMLElement>(`${selector}:not(:disabled)`);
      if (target) {
        target.focus();
        return;
      }
    }
  }

  /**
   * Abre o projeto `id` no modal (linha, "Novo projeto", Anterior/Próxima) e, sem alteração na aba,
   * relê o case do R2. `focus` vai para o `renderDialog`, nas duas vezes que ele desenha.
   */
  async function openProject(id: string, ...focus: string[]) {
    const item = manifest?.items[id];
    if (!item) {
      return;
    }
    selectedId = id;
    renderDialog(...focus);
    renderList();
    if (!dialog.isOpen) {
      openerId = id;
      dialog.open();
    }
    guide?.sync();
    // Sem alteração na aba, o modal mostra o case mais novo do R2.
    if (!isPendingHover(item) && changeCount() === 0) {
      await rereadCase(item, id, focus);
    }
  }

  /**
   * Relê o case do projeto aberto. Uma resposta que começou antes de um save, ou durante ele, é
   * descartada (#590): voltaria a versão de antes do PUT.
   */
  async function rereadCase(item: DirectoryItem, id: string, focus: string[]) {
    const epoch = saveEpoch;
    let remote: Awaited<ReturnType<typeof fetchShowcaseFromR2>>;
    try {
      remote = await fetchShowcaseFromR2(item.slug);
    } catch {
      // Rede ou tempo esgotado (#590): o modal continua com o case que a aba já tinha.
      if (selectedId === id) {
        toast(
          'Não foi possível reler o case do R2; o modal mostra a versão já carregada.',
          'error'
        );
      }
      return;
    }
    if (
      remote &&
      manifest &&
      !saving &&
      epoch === saveEpoch &&
      changeCount() === 0 &&
      selectedId === id
    ) {
      cases[item.slug] = remote.showcase;
      caseVersions.set(item.slug, remote.version);
      baseline = snapshot(manifest);
      // Só devolve o foco a quem ainda o tinha (Anterior/Próxima): quem já saiu dali fica.
      renderDialog(...focus.filter((selector) => document.activeElement?.matches(selector)));
      refresh();
    }
  }

  function moveProject(dir: -1 | 1) {
    if (!manifest || !selectedId) {
      return;
    }
    const next = moveInDialog(dialogBodyEl, manifest.order, selectedId, dir);
    if (!next) {
      return;
    }
    manifest = { ...manifest, order: next };
    refresh();
    toast('Ordem atualizada.', 'success');
  }

  function step(dir: -1 | 1, action: string) {
    if (!manifest || !selectedId) {
      return;
    }
    const next = stepInDialog(manifest.order, visibleIds(), selectedId, dir, 'projeto', toast);
    if (next) {
      // Como abrir pela linha: o case vem de novo do R2 quando não há alteração (#464).
      void openProject(next, `[data-action="${action}"]`);
    }
  }

  /** "Novo projeto" cria o projeto no topo da lista e já abre o modal dele. */
  function addProject() {
    if (!manifest) {
      return;
    }
    const taken = new Set([...Object.keys(manifest.items), ...otherSlugs]);
    const id = uniqueId(`projeto-${Date.now().toString(36)}`, taken);
    const item: DirectoryItem = {
      id,
      slug: id,
      title: NEW_PROJECT_TITLE,
      category,
      hover: { key: 'hover/pending.jpg' },
    };
    manifest = {
      ...manifest,
      order: [id, ...manifest.order],
      items: { ...manifest.items, [id]: item },
    };
    cases[item.slug] = emptyCase(item);
    refresh();
    void openProject(id);
    toast('Envie o fundo de hover e ajuste o título.', 'success');
  }

  function deleteOpenProject() {
    const item = manifest && selectedId ? manifest.items[selectedId] : null;
    if (!manifest || !item) {
      return;
    }
    if (!window.confirm(`Apagar “${item.title || item.slug}”?`)) {
      return;
    }
    // O foco volta para a linha visível que ficou no lugar do apagado (#427).
    openerId = rowAfterRemoval(manifest.order, visibleIds(), item.id);
    const items = { ...manifest.items };
    delete items[item.id];
    manifest = { ...manifest, order: manifest.order.filter((entry) => entry !== item.id), items };
    delete cases[item.slug];
    pendingCaseDeletes.set(item.slug, null);
    dialog.close();
    refresh();
    toast('Projeto removido da lista. Salve para gravar.', 'success');
  }

  /** ↑ ↓, Remover, "Lado a lado" (#725) e "Adicionar texto" da "Página do projeto". */
  function editPage(action: string, index: number) {
    const item = manifest && selectedId ? manifest.items[selectedId] : null;
    const edit = item ? editPageItems(caseFor(item).media, action, index) : null;
    if (!item || !edit) {
      return;
    }
    caseFor(item).media = edit.items;
    // O foco segue o item (o botão que andou, o campo do texto novo) ou cai em "Adicionar texto".
    const row = `[data-media-index="${edit.focus}"]`;
    renderDialog(
      `${row} [data-action="${action}"]`,
      `${row} [data-field="text-body"]`,
      `${row} button`,
      '[data-action="add-text"]'
    );
    refresh();
  }

  async function replaceHover(item: DirectoryItem, file: File) {
    const key = versionedObjectKey('hover', item.slug, file);
    const size = await readImageSize(file);
    await uploadMedia(file, key);
    janitor.track(key);
    item.hover = {
      key,
      width: size.width,
      height: size.height,
    };
    const showcase = caseFor(item);
    showcase.videoPreview = key;
    renderDialog();
    refocusFileField(dialogBodyEl, '[data-field="hover-file"]');
    refresh();
    toast('Hover enviado.', 'success');
  }

  async function addMedia(item: DirectoryItem, file: File) {
    const type = mediaTypeFromFile(file);
    const size = await readImageSize(file);
    let src: string;
    let formats: ShowcaseMediaItem['formats'];
    if (type === 'image') {
      // Still: o ResponsiveImage pede `<stem>.<formato>` antes do fallback (#41).
      const stem = versionedObjectStem('showcase', item.slug);
      const ext = extFromFile(file);
      formats = await uploadStill(file, stem, ext, { upload: uploadMedia, encode: encodeWebp });
      src = `${stem}.${ext}`;
      janitor.track(src);
    } else {
      src = versionedObjectKey('showcase', item.slug, file);
      await uploadMedia(file, src);
      janitor.track(src);
    }
    const showcase = caseFor(item);
    showcase.media = [...showcase.media, newShowcaseMedia(type, src, size, formats)];
    renderDialog();
    refocusFileField(dialogBodyEl, '[data-action="add-media"]');
    refresh();
    toast('Anexo enviado.', 'success');
  }

  /**
   * Every case of the board, straight from R2, with its version (#93). A read
   * error aborts the load (404 = no case yet). An invalid case does not (#215):
   * it stays out of `cases` (the board edits an empty one) but keeps its
   * version, so saving overwrites it with a valid case.
   */
  async function loadCases(current: DirectoryManifest): Promise<{
    cases: Record<string, ShowcaseCase>;
    versions: Map<string, BaseVersion>;
    invalid: InvalidCase[];
  }> {
    const read = httpDbReader(undefined, freshDbFetch);
    const slugs = current.order
      .map((id) => current.items[id]?.slug)
      .filter((slug): slug is string => Boolean(slug));
    const entries = await Promise.all(
      slugs.map(async (slug) => {
        const data = await read(DB_DOCUMENT.showcase(slug));
        if (data == null) {
          return { slug, showcase: null, version: null };
        }
        const version = await documentVersion(data);
        try {
          return { slug, showcase: parseShowcaseCase(data), version };
        } catch (err) {
          return { slug, showcase: null, version, reason: invalidCaseReason(err) };
        }
      })
    );
    const loaded: Record<string, ShowcaseCase> = {};
    const versions = new Map<string, BaseVersion>();
    const invalid: InvalidCase[] = [];
    for (const entry of entries) {
      versions.set(entry.slug, entry.version);
      if (entry.showcase) {
        loaded[entry.slug] = entry.showcase;
      } else if ('reason' in entry && entry.reason !== undefined) {
        invalid.push({ slug: entry.slug, reason: entry.reason });
      }
    }
    return { cases: loaded, versions, invalid };
  }

  /** A outra listagem no R2; null quando ela ainda não existe (404). */
  async function fetchOtherListing(): Promise<DirectoryManifest | null> {
    try {
      return parseDirectoryManifest(await fetchCatalogFromR2(otherCategory as CatalogName));
    } catch (err) {
      if (err instanceof AdminApiError && err.status === 404) {
        return null;
      }
      throw err;
    }
  }

  /**
   * Slugs que outro projeto deixou nesta aba (trocou o slug ou foi apagado) e que o save ainda vai
   * tirar do bucket. Ninguém mais os usa antes do save (#590): numa troca encadeada (Y b→c, X a→b),
   * o PUT de b com o case de X passaria (a base é a versão de Y) e, se o PUT de c falhasse, o case
   * de Y se perderia ao recarregar.
   */
  function freedSlugs(itemId: string): string[] {
    return [...pendingCaseDeletes].filter(([, owner]) => owner !== itemId).map(([slug]) => slug);
  }

  /** Por que o slug não pode ir para este projeto (o texto do toast), ou null se pode. */
  function slugRefusal(slug: string, itemId: string): string | null {
    if (otherSlugs.has(slug)) {
      return `O slug "${slug}" já é usado em ${otherLabel}.`;
    }
    const sameBoard = Object.values(manifest?.items ?? {}).some(
      (entry) => entry.id !== itemId && entry.slug === slug
    );
    if (sameBoard) {
      return `O slug "${slug}" já é usado em outro projeto desta lista.`;
    }
    return freedSlugs(itemId).includes(slug)
      ? `O slug "${slug}" acabou de sair de outro projeto. Salve antes de usá-lo de novo.`
      : null;
  }

  /**
   * Traz de volta a fila que um save anterior deixou no navegador (#590). Slug que voltou a ser
   * listado, ou que já saiu do bucket, sai da fila. O slug antigo de um projeto cujo slug novo não
   * chegou a ser gravado (`held`) guarda o case dele: o quadro o carrega no slug novo, e o save
   * seguinte grava o novo e só então apaga o antigo. Na dúvida (o slug novo já tem documento, o
   * projeto sumiu ou o documento é inválido), o slug sai da fila sem apagar nada: o documento fica
   * para a lista de órfãos do dono (`packages/catalog/scripts/list-showcase-orphans.ts`).
   * Devolve os títulos dos projetos cujo case voltou.
   */
  async function restoreCaseDeletes(
    current: DirectoryManifest,
    otherKnown: boolean
  ): Promise<{ recovered: string[]; queued: string[] }> {
    pendingCaseDeletes.clear();
    const listed = new Set([...directorySlugs(current), ...otherSlugs]);
    const read = httpDbReader(undefined, freshDbFetch);
    const dropped: string[] = [];
    const recovered: string[] = [];
    const queued: string[] = [];
    for (const entry of readStoredCaseDeletes(category)) {
      const outcome = listed.has(entry.slug)
        ? 'drop'
        : await restoreCaseDelete(entry, current, otherKnown, read);
      if (outcome === 'drop') {
        dropped.push(entry.slug);
      } else if (outcome === 'queued') {
        queued.push(entry.slug);
      } else if (outcome !== 'later') {
        recovered.push(outcome.title);
      }
    }
    updateStoredCaseDeletes(category, [], dropped);
    return { recovered, queued };
  }

  /**
   * Um slug guardado que nenhuma listagem usa (ver `restoreCaseDeletes`): `'queued'` volta para a
   * fila, `'drop'` sai dela sem apagar nada, `'later'` fica guardado para a próxima carga, e
   * `{ title }` é o projeto cujo case voltou do slug antigo.
   */
  async function restoreCaseDelete(
    entry: StoredCaseDelete,
    current: DirectoryManifest,
    otherKnown: boolean,
    read: (path: string) => Promise<unknown>
  ): Promise<'queued' | 'drop' | 'later' | { title: string }> {
    let data: unknown;
    try {
      data = await read(DB_DOCUMENT.showcase(entry.slug));
    } catch {
      return 'later';
    }
    const version = data == null ? null : await documentVersion(data);
    // Só o documento que esta fila deixou (B1 do review da #590): outro que alguém gravou depois no
    // mesmo slug (a outra listagem, outro navegador, o admin do beta) não é apagado nem adotado.
    if (version === null || version !== entry.version) {
      return 'drop';
    }
    if (entry.held) {
      const item =
        entry.id !== null && Object.hasOwn(current.items, entry.id)
          ? current.items[entry.id]
          : undefined;
      return adoptHeldCase(entry, data, item, otherKnown);
    }
    pendingCaseDeletes.set(entry.slug, entry.id);
    caseVersions.set(entry.slug, version);
    return 'queued';
  }

  /** Slug antigo `held`: o case volta para o slug novo do projeto, e o antigo para a fila. */
  async function adoptHeldCase(
    entry: StoredCaseDelete,
    data: unknown,
    item: DirectoryItem | undefined,
    otherKnown: boolean
  ): Promise<'drop' | 'later' | { title: string }> {
    if (item && !otherKnown) {
      // Sem a outra listagem não dá para saber se o slug antigo virou dela: tenta na próxima carga.
      return 'later';
    }
    const adopted = heldCase(data, item);
    if (!(adopted && item)) {
      return 'drop';
    }
    cases[item.slug] = adopted;
    pendingCaseDeletes.set(entry.slug, entry.id);
    caseVersions.set(entry.slug, entry.version);
    return { title: item.title || item.slug };
  }

  /**
   * O case guardado no slug antigo, já no slug novo do projeto; null na dúvida (projeto sumiu,
   * documento inválido ou o slug novo já tem documento no R2).
   */
  function heldCase(data: unknown, item: DirectoryItem | undefined): ShowcaseCase | null {
    if (!item || caseVersions.get(item.slug) != null) {
      return null;
    }
    try {
      return { ...parseShowcaseCase(data), slug: item.slug };
    } catch {
      return null;
    }
  }

  async function loadFromR2() {
    try {
      const raw = await fetchCatalogFromR2(catalogName);
      const loaded = parseDirectoryManifest(raw);
      const loadedVersion = await documentVersion(raw);
      // Sem a outra listagem a board ainda abre; o save confere de novo.
      const other = await fetchOtherListing().catch(() => undefined);
      otherSlugs = directorySlugs(other ?? null);
      const stored = await loadCases(loaded);
      cases = stored.cases;
      caseVersions = stored.versions;
      // A base da contagem sai antes da fila guardada: um case recuperado conta como alteração.
      baseline = snapshot(loaded);
      const { recovered, queued } = await restoreCaseDeletes(loaded, other !== undefined);
      manifest = loaded;
      manifestVersion = loadedVersion;
      janitor.reset(mediaState(loaded));
      loadFailed = false;
      setR2Status(r2StatusEl, true);
      // Com case inválido, o Salvar já abre ligado: salvar é o conserto (#215). Também com a fila
      // que um save anterior deixou (#590): salvar termina a limpeza.
      retryPending = stored.invalid.length > 0 || pendingCaseDeletes.size > 0 ? 'retry' : 'none';
      renderLoadNotice(stored.invalid);
      refresh();
      // O dono vê o que o próximo save vai tirar do bucket por causa de um save anterior (#590).
      const notices = [
        recovered.length > 0
          ? `Case recuperado do endereço antigo: ${recovered.join(', ')}. Salve para concluir a troca de slug.`
          : '',
        queued.length > 0
          ? `Um save anterior não terminou de apagar: ${queued.join(', ')}. Salve para tirá-los do R2.`
          : '',
      ].filter(Boolean);
      if (notices.length > 0) {
        toast(notices.join(' '), 'error', 10000);
      }
    } catch {
      manifest = null;
      baseline = null;
      selectedId = null;
      loadFailed = true;
      setR2Status(r2StatusEl, false);
      renderLoadNotice([]);
      renderLoadError();
    }
  }

  /**
   * Os slugs da fila que este save apaga, com a base de cada um em `bases`, e o slug novo de cada
   * projeto renomeado (o antigo só sai depois do novo gravado, #462).
   */
  async function planCaseDeletes(
    queued: readonly string[],
    savedCases: ReadonlyMap<string, ShowcaseCase>,
    savedManifest: DirectoryManifest,
    read: (path: string) => Promise<unknown>,
    bases: Record<string, BaseVersion>
  ): Promise<{ deletes: string[]; replacedBy: Map<string, string> }> {
    const deletes: string[] = [];
    // Um conflito antigo no R2 não pode apagar o case que a outra listagem usa. Slug que esta aba
    // nunca carregou nem gravou (#590, itens 7 e 8): o documento que estiver lá é um órfão antigo,
    // que fica para a lista do dono; ele não pode travar o save.
    const candidates = queued.filter(
      (slug) => !savedCases.has(slug) && !otherSlugs.has(slug) && caseVersions.has(slug)
    );
    for (const slug of candidates) {
      // Documento que já saiu do bucket (um DELETE que apagou e perdeu a resposta) sai da fila.
      if ((await read(DB_DOCUMENT.showcase(slug))) == null) {
        caseVersions.set(slug, null);
        continue;
      }
      deletes.push(slug);
      // O case que sai do bucket também confere a versão (#462): uma edição feita noutra aba
      // depois que esta carregou não é apagada sem ninguém ver.
      bases[DB_DOCUMENT.showcase(slug)] = caseVersions.get(slug) ?? null;
    }
    return { deletes, replacedBy: renamedSlugs(queued, savedManifest) };
  }

  /** Slug antigo → slug novo de cada projeto renomeado da fila, na listagem que o save grava. */
  function renamedSlugs(
    queued: readonly string[],
    savedManifest: DirectoryManifest
  ): Map<string, string> {
    const replacedBy = new Map<string, string>();
    for (const slug of queued) {
      const id = pendingCaseDeletes.get(slug);
      const next =
        id != null && Object.hasOwn(savedManifest.items, id)
          ? savedManifest.items[id]?.slug
          : undefined;
      if (next) {
        replacedBy.set(slug, next);
      }
    }
    return replacedBy;
  }

  /**
   * Slug da fila que este save não apagou (a listagem gravada ainda o usava) e que a aba já não usa,
   * fora da outra listagem e com documento no R2 (#619): fica na fila para o próximo save. Ex.: a→b→a antes do save e a→c
   * durante ele. O documento continua listado no R2 até o próximo save, que grava a listagem nova
   * e só então o apaga, com a versão que este save gravou (invariante 3 do ADR 016).
   */
  function stillToDelete(slug: string, deleted: readonly string[]): boolean {
    const usedNow = Object.values(manifest?.items ?? {}).some((item) => item.slug === slug);
    return (
      !deleted.includes(slug) && !usedNow && !otherSlugs.has(slug) && caseVersions.get(slug) != null
    );
  }

  /** O que o navegador guarda da fila (#590), com a versão do documento que ela deixou no slug. */
  function storedEntries(slugs: readonly [string, boolean][]): StoredCaseDelete[] {
    return slugs.flatMap(([slug, held]) => {
      const version = caseVersions.get(slug);
      return version ? [{ slug, id: pendingCaseDeletes.get(slug) ?? null, held, version }] : [];
    });
  }

  async function save() {
    const current = manifest;
    if (saving || !current) {
      return;
    }
    const missingHover = current.order.some((entry) => {
      const item = current.items[entry];
      return item ? isPendingHover(item) : false;
    });
    if (missingHover) {
      toast('Envie o fundo de hover de cada projeto novo antes de salvar.', 'error');
      return;
    }
    // Regravar um case inválido apaga o texto dele: só com o ok de quem salva (#215).
    const listedSlugs = new Set(current.order.map((entry) => current.items[entry]?.slug));
    // Também o inválido que trocou de slug: o save apaga o documento dele (#462).
    const overwritten = invalidCases.filter(({ slug }) => {
      const renamedBy = pendingCaseDeletes.get(slug);
      return (
        listedSlugs.has(slug) || (renamedBy != null && Object.hasOwn(current.items, renamedBy))
      );
    });
    if (
      overwritten.length > 0 &&
      !window.confirm(
        `Salvar troca por um case vazio o case inválido de: ${overwritten
          .map(({ slug }) => slug)
          .join(', ')}. O texto dele se perde (as mídias ficam no bucket). Continuar?`
      )
    ) {
      return;
    }
    saving = true;
    saveEpoch += 1;
    syncSaveState();
    try {
      parseDirectoryManifest(current);
      // A outra board pode ter salvo depois que esta abriu: confere no R2.
      let other: DirectoryManifest | null;
      try {
        other = await fetchOtherListing();
      } catch {
        throw new Error(`Não consegui ler ${otherLabel} para conferir os slugs. Tente de novo.`);
      }
      otherSlugs = directorySlugs(other);
      const conflicts =
        category === 'branding'
          ? crossDirectorySlugConflicts(current, other)
          : crossDirectorySlugConflicts(other, current);
      if (conflicts.length > 0) {
        throw new Error(
          `Slug já usado em ${otherLabel}: ${conflicts.join(', ')}. Troque o slug antes de salvar.`
        );
      }
      const showcases = new Map<string, ShowcaseCase>();
      for (const id of current.order) {
        const item = current.items[id];
        if (!item) {
          continue;
        }
        const stored = caseFor(item);
        const showcase = parseShowcaseCase({
          ...stored,
          // the listing title is the Portuguese one: an English title stays (ADR 013)
          title: setLocalized(stored.title, 'pt', item.title || item.slug),
          slug: item.slug,
          category: item.category,
          videoPreview: item.hover.key,
        });
        cases[item.slug] = showcase;
        showcases.set(item.slug, showcase);
      }
      // O que vai ser gravado, tirado antes dos PUTs (#461): a listagem e os cases saem destas
      // cópias, não dos objetos que o modal edita (#491). Uma edição feita durante o save fica só
      // na aba e continua contada, e a poda parte das mídias gravadas.
      const savedManifest = structuredClone(current);
      const savedCases = structuredClone(showcases);
      const savedBaseline = snapshot(savedManifest, Object.fromEntries(savedCases));
      const savedMedia = structuredClone(mediaState(current));
      // A fila de deletes também: um slug trocado durante o save fica para o próximo.
      const queued = [...pendingCaseDeletes.keys()];
      // Outra aba pode ter salvo (e apagado mídias) depois que esta carregou:
      // nada é gravado se o manifesto ou algum case mudou no R2 (#93).
      const bases: Record<string, BaseVersion> = {
        [DB_DOCUMENT.catalog(catalogName)]: manifestVersion,
      };
      // Slug que a board não carregou (renomeado, projeto novo): vale o que
      // o R2 tem agora, como antes do #93; um case deixado lá por um rename
      // antigo não pode travar o save para sempre.
      const read = httpDbReader(undefined, freshDbFetch);
      for (const slug of savedCases.keys()) {
        if (!caseVersions.has(slug)) {
          const data = await read(DB_DOCUMENT.showcase(slug));
          caseVersions.set(slug, data == null ? null : await documentVersion(data));
        }
        bases[DB_DOCUMENT.showcase(slug)] = caseVersions.get(slug) ?? null;
      }
      const { deletes, replacedBy } = await planCaseDeletes(
        queued,
        savedCases,
        savedManifest,
        read,
        bases
      );
      await assertUnchanged(bases);
      // Antes da listagem nova ir para o R2 (#590): se a aba fechar no meio do save, o slug antigo
      // de um projeto renomeado guarda o case dele até o slug novo ser gravado.
      updateStoredCaseDeletes(
        category,
        storedEntries(deletes.map((slug) => [slug, replacedBy.has(slug)]))
      );
      manifestVersion = await putCatalog(catalogName, savedManifest, manifestVersion);
      // Case que outra aba gravou entre a conferência e o PUT: salvar de novo
      // não resolve, só recarregar.
      let staleCase = false;
      const result = await writeDirectoryCases(
        {
          putShowcase: async (slug, showcase) => {
            const base = caseVersions.get(slug) ?? null;
            try {
              caseVersions.set(slug, await putShowcase(slug, showcase, base));
            } catch (err) {
              staleCase ||= err instanceof AdminApiError && err.status === 409;
              throw err;
            }
          },
          deleteShowcase: async (slug) => {
            // Só a versão que esta aba carregou sai do bucket (#590): 409 se outra aba gravou.
            try {
              await deleteShowcase(slug, caseVersions.get(slug) ?? null);
            } catch (err) {
              staleCase ||= err instanceof AdminApiError && err.status === 409;
              throw err;
            }
            caseVersions.set(slug, null);
          },
          reindexDatabase,
        },
        savedCases,
        deletes,
        replacedBy
      );
      // Sai da fila o que saiu do bucket e o que não deve ser apagado (voltou
      // à lista ou é da outra listagem); fica o delete que falhou ou foi segurado.
      const kept = [...result.failedDeletes, ...result.heldDeletes];
      const done = queued.filter((slug) => !kept.includes(slug) && !stillToDelete(slug, deletes));
      // O navegador guarda o que ficou (#590): `held` quando o slug novo não foi gravado.
      updateStoredCaseDeletes(
        category,
        storedEntries([
          ...result.failedDeletes.map((slug): [string, boolean] => [slug, false]),
          ...result.heldDeletes.map((slug): [string, boolean] => [slug, true]),
        ]),
        done
      );
      for (const slug of done) {
        pendingCaseDeletes.delete(slug);
      }
      // Case inválido já regravado (ou removido) sai do aviso, mesmo com o
      // índice ainda falhando por outro documento.
      renderLoadNotice(
        invalidCases.filter(({ slug }) => result.failedPuts.includes(slug) || kept.includes(slug))
      );
      if (!isCleanSave(result)) {
        // O Salvar continua ligado: salvar de novo regrava tudo.
        retryPending =
          result.failedPuts.length === 0 && kept.length === 0 && !staleCase ? 'index' : 'retry';
        if (retryPending === 'index') {
          // Tudo gravado, só o db.json não: a contagem parte do que foi gravado.
          baseline = savedBaseline;
          savedOnce = true;
        }
        toast(
          staleCase
            ? // O conflito não esconde a falha do índice (#204).
              `Lista salva, mas ${STALE_DOCUMENT_ERROR}${
                result.reindexError === null
                  ? ''
                  : ` E o índice (db.json) não foi atualizado: ${result.reindexError}.`
              }`
            : partialSaveMessage(result),
          'error',
          10000
        );
        return;
      }
      baseline = savedBaseline;
      savedOnce = true;
      // Só depois dos documentos novos gravados: o que saiu deles sai do bucket.
      const leftover = await janitor.afterSave(savedMedia, mediaState(manifest ?? current));
      retryPending = leftover.length > 0 ? 'retry' : 'none';
      toast(
        leftover.length ? leftoverMediaToast(leftover) : SAVED_TOAST,
        leftover.length ? 'error' : 'success',
        leftover.length ? 10000 : undefined
      );
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Falha ao salvar.', 'error');
    } finally {
      saving = false;
      saveEpoch += 1;
      refresh();
    }
  }

  const actions: Record<string, Action> = {
    'move-up': () => moveProject(-1),
    'move-down': () => moveProject(1),
    prev: () => step(-1, 'prev'),
    next: () => step(1, 'next'),
    new: addProject,
    delete: deleteOpenProject,
    save,
  };

  root.addEventListener('click', (event) => {
    const el = event.target as HTMLElement;
    const target = el.closest('[data-action]');
    if (target instanceof HTMLElement) {
      const action = target.dataset.action ?? '';
      if (action === 'retry') {
        void loadFromR2();
      } else if (action === 'select') {
        void openProject(target.dataset.id ?? '');
      } else if (action === 'add-text' || target.dataset.index !== undefined) {
        // `add-media` é o campo de arquivo (evento `change`), não um clique.
        if (target instanceof HTMLButtonElement) {
          editPage(action, Number(target.dataset.index));
        }
      } else if (manifest && actions[action]) {
        void actions[action]();
      }
      return;
    }
    // A linha inteira abre o projeto; o botão da coluna Projeto é o caminho do teclado.
    const row = el.closest('tr[data-item]');
    if (row instanceof HTMLElement && row.dataset.item) {
      void openProject(row.dataset.item);
    }
  });

  dialogBodyEl.addEventListener('submit', (event) => event.preventDefault());

  root.addEventListener('input', (event) => {
    const field = event.target;
    if (field instanceof HTMLTextAreaElement) {
      editTextBlockField(field, event);
      return;
    }
    if (!(field instanceof HTMLInputElement) || field.type === 'file') {
      return;
    }

    if (field.matches('[data-search-input]')) {
      search = field.value;
      renderList();
      return;
    }

    const item = selectedId && manifest ? manifest.items[selectedId] : null;
    if (!item || !manifest) {
      return;
    }

    if (field.dataset.field === 'title') {
      item.title = field.value;
      const showcase = caseFor(item);
      showcase.title = setLocalized(showcase.title, 'pt', field.value || item.slug);
      if (isPendingHover(item)) {
        const taken = new Set(
          Object.values(manifest.items)
            .filter((entry) => entry.id !== item.id)
            .flatMap((entry) => [entry.id, entry.slug])
            .concat([...otherSlugs], freedSlugs(item.id))
        );
        const nextSlug = uniqueId(slugify(field.value), taken);
        if (nextSlug !== item.slug) {
          const moved = cases[item.slug];
          if (moved) {
            delete cases[item.slug];
            moved.slug = nextSlug;
            cases[nextSlug] = moved;
          }
          item.slug = nextSlug;
          const slugInput = dialogBodyEl.querySelector('[data-field="slug"]');
          if (slugInput instanceof HTMLInputElement) {
            slugInput.value = item.slug;
          }
        }
      }
      const heading = dialogBodyEl.querySelector('[data-dialog-title]');
      if (heading) {
        heading.textContent = item.title || item.slug;
      }
      refreshOpenRow();
      return;
    }

    if (field.dataset.field === 'title-en') {
      const showcase = caseFor(item);
      showcase.title = setLocalized(showcase.title, 'en', field.value);
      refreshOpenRow();
      return;
    }

    if (field.dataset.field === 'year') {
      const year = parseDirectoryYearInput(field.value);
      if (year === undefined) {
        // Mantém o último ano válido, como o slug. Sem aviso enquanto digita ("2", "20"…): o
        // campo volta para o último ano válido e avisa ao sair (`change`).
        field.setAttribute('aria-invalid', 'true');
        return;
      }
      field.removeAttribute('aria-invalid');
      if (year === null) {
        delete item.year;
      } else {
        item.year = year;
      }
      refreshOpenRow();
      return;
    }

    if (field.dataset.field?.startsWith('text-color')) {
      const color = parseHexColorInput(field.value);
      if (color === undefined) {
        // Como o ano: mantém a última cor válida e avisa ao sair (`change`).
        field.setAttribute('aria-invalid', 'true');
        return;
      }
      field.removeAttribute('aria-invalid');
      if (color === null) {
        delete item.textColor;
      } else {
        item.textColor = color;
      }
      syncTextColorFields(item, field);
      refreshOpenRow();
      return;
    }

    if (field.dataset.field === 'slug') {
      const previous = item.slug;
      // `slugify` nunca devolve vazio (cai em "item").
      const nextSlug = slugify(field.value);
      const refusal = nextSlug !== previous ? slugRefusal(nextSlug, item.id) : null;
      if (refusal) {
        // Mantém o último slug válido: o case não pode sobrescrever o de outro
        // projeto. O campo volta para ele ao sair (listener de `change`).
        if (!field.hasAttribute('aria-invalid')) {
          toast(refusal, 'error');
        }
        field.setAttribute('aria-invalid', 'true');
        return;
      }
      field.removeAttribute('aria-invalid');
      if (nextSlug !== previous) {
        // O documento do slug antigo sai do bucket no save (#462). Só entra na fila o slug que
        // existe no R2 (versão carregada ou salva por esta aba), não os do meio da digitação.
        if (caseVersions.get(previous) != null && !pendingCaseDeletes.has(previous)) {
          pendingCaseDeletes.set(previous, item.id);
        }
        const moved = cases[previous];
        if (moved) {
          delete cases[previous];
          moved.slug = nextSlug;
          cases[nextSlug] = moved;
        }
      }
      item.slug = nextSlug;
      refreshOpenRow();
      return;
    }

    editTextBlockField(field, event);
  });

  /** Título e texto de um bloco de texto do case (#348), em PT ou EN, com o contador (#474). */
  function editTextBlockField(field: HTMLInputElement | HTMLTextAreaElement, event: Event) {
    const kind = field.dataset.field;
    const item = selectedId && manifest ? manifest.items[selectedId] : null;
    const block = item ? caseFor(item).media[Number(field.dataset.index)] : undefined;
    if (!isTextBlockField(kind) || block?.type !== 'text') {
      return;
    }
    editTextBlock(block, kind, field.value);
    syncCount(field);
    // Colado até o limite: o `maxlength` corta o excesso em silêncio; o toast (região viva
    // educada, `role="status"`) avisa. Digitar até o limite não avisa.
    if (
      (event as InputEvent).inputType === 'insertFromPaste' &&
      field.value.length >= field.maxLength
    ) {
      toast('Texto colado cortado no limite.', 'error', 5000);
    }
    refreshOpenRow();
  }

  root.addEventListener('change', async (event) => {
    const field = event.target;
    if (!(field instanceof HTMLInputElement)) {
      return;
    }

    if (field.dataset.field === 'slug') {
      // Slug recusado: o campo mostra o que vai ser salvo de fato.
      const item = selectedId && manifest ? manifest.items[selectedId] : null;
      if (item && field.hasAttribute('aria-invalid')) {
        field.value = item.slug;
        field.removeAttribute('aria-invalid');
      }
      return;
    }

    if (field.dataset.field === 'year') {
      // Ano recusado (#721): o campo mostra o que vai ser salvo de fato.
      const item = selectedId && manifest ? manifest.items[selectedId] : null;
      if (item && field.hasAttribute('aria-invalid')) {
        field.value = item.year === undefined ? '' : String(item.year);
        field.removeAttribute('aria-invalid');
        toast(
          `Ano inválido: use 4 algarismos, de ${DIRECTORY_YEAR_MIN} a ${DIRECTORY_YEAR_MAX}. O campo voltou ao último ano válido.`,
          'error'
        );
      }
      return;
    }

    if (field.dataset.field === 'text-color') {
      const item = selectedId && manifest ? manifest.items[selectedId] : null;
      if (item && field.hasAttribute('aria-invalid')) {
        field.value = item.textColor ?? '';
        field.removeAttribute('aria-invalid');
        toast(
          'Cor inválida: use um hex como #1a2b3c. O campo voltou à última cor válida.',
          'error'
        );
      }
      return;
    }

    const file = field.files?.[0];
    const item = selectedId && manifest ? manifest.items[selectedId] : null;
    if (!file || !item) {
      return;
    }
    const upload =
      field.dataset.field === 'hover-file'
        ? replaceHover
        : field.dataset.action === 'add-media'
          ? addMedia
          : null;
    if (!upload) {
      return;
    }
    try {
      await withUploadIndicator(field, [file], () => upload(item, file));
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Falha no upload.', 'error');
    }
  });

  if (searchInput instanceof HTMLInputElement) {
    searchInput.value = '';
  }

  /** Mídias e textos da página de cada projeto, pelo id (o passo opcional do guia). */
  function pageItemCounts(current: DirectoryManifest): Record<string, number> {
    return Object.fromEntries(
      current.order.map((id) => {
        const item = current.items[id];
        return [id, item ? ((cases[item.slug] ?? cases[item.id])?.media.length ?? 0) : 0];
      })
    );
  }

  guide = mountGuide(root, DIRECTORY_GUIDE, {
    snapshot: () =>
      manifest && baseline
        ? {
            manifest,
            savedIds: baseline.order,
            selectedId,
            changes: changeCount(),
            // Salvando conta como pendente, como no Acervo: o `baseline` muda antes do índice.
            savePending: saving || retryPending !== 'none',
            otherSlugs,
            pageItems: pageItemCounts(manifest),
            dialogOpen: dialog.isOpen,
          }
        : null,
    loadFailed: () => loadFailed,
    // Uma tarefa só, sem filtro: nada a ligar nem "Abrir uma".
    onStart: () => undefined,
    openPiece: (id) => void openProject(id),
    openFirst: () => undefined,
  });

  bindBrokenImageFallback(listEl);
  bindBrokenImageFallback(dialogBodyEl);

  syncSaveState();
  await loadFromR2();
}
