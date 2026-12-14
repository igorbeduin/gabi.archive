import {
  ARCHIVE_DESCRIPTION_MAX_LENGTH,
  type ArchiveImage,
  type ArchiveItem,
  type ArchiveManifest,
  imageFormatsOf,
  isArchiveVideoKey,
  type LocalizedText,
  localize,
  parseArchiveManifest,
  resolveMediaImageUrl,
  resolveMediaUrl,
  setLocalized,
} from '@gabi/catalog';
import {
  type BaseVersion,
  fetchCatalogFromR2,
  pruneMedia,
  putCatalog,
  uploadMedia,
} from '@lib/admin-api';
import {
  bindAdminDialog,
  DIALOG_STEP_BUTTONS,
  dialogHeadMarkup,
  dialogNavMarkup,
  dialogOrderMarkup,
} from '@lib/admin-dialog';
import {
  addExtraImage,
  applyDescription,
  DESCRIPTION_FIELDS,
  descriptionFieldsMarkup,
  extraImagesMarkup,
  hasDescriptionTooLong,
  isDescriptionField,
  moveExtraImage,
  removeExtraImage,
  syncDescriptionCount,
} from '@lib/archive-extras';
import { ARCHIVE_GUIDE, guideTask } from '@lib/archive-guide';
import {
  ARCHIVE_FILE_ACCEPT,
  type ArchiveMediaDeps,
  applyArchiveMedia,
  uploadArchiveMedia,
} from '@lib/archive-media';
import {
  ARCHIVE_FILTERS,
  type ArchiveFilter,
  archiveFilterCounts,
  bulkDeleteMessage,
  deletePiecesLabel,
  isArchiveFilter,
  matchesArchiveFilter,
  NEW_PIECE_TITLE,
  selectedLabel,
} from '@lib/archive-table';
import {
  escapeHtml,
  localizedInputs,
  showToast,
  type ToastState,
  toggleInSet,
  uniqueId,
} from '@lib/board-ui';
import { countListChanges, dataTableMarkup, pieceCellMarkup, positionLabel } from '@lib/data-table';
import { documentVersion } from '@lib/document-version';
import { type Guide, mountGuide } from '@lib/guide-ui';
import { createMediaJanitor } from '@lib/media-janitor';
import { readImageSize, readVideoSize } from '@lib/media-keys';
import { encodeWebp } from '@lib/still-upload';
import {
  bindBrokenImageFallback,
  focusRow,
  lockFileInputs,
  moveInDialog,
  type RetryPending,
  refreshRow,
  requireEl,
  rowAfterRemoval,
  saveAndPrune,
  setR2Status,
  stepInDialog,
  syncSaveControls,
  withUploadIndicator,
} from '@lib/table-board';

/** Id do título do modal da peça (o `labelledby` do `AdminDialog` no `ArchiveBoard.astro`). */
export const ARCHIVE_DIALOG_TITLE_ID = 'archive-dialog-title';

/** Tabela e busca seguem o português (ADR 013). */
const pt = (value: LocalizedText) => localize(value, 'pt');

const KEY_HAS_EXT = /\.[a-z0-9]{2,5}$/i;

function previewSrc(item: ArchiveImage): string {
  if (item.key.endsWith('/pending.jpg')) {
    return '';
  }
  try {
    return resolveMediaImageUrl(item.key, item.ext);
  } catch {
    return '';
  }
}

/** Nome do arquivo de fallback no bucket (a chave do Acervo não tem extensão, #41). */
function fileName(item: ArchiveItem): string {
  if (item.key.endsWith('/pending.jpg')) {
    return 'sem arquivo';
  }
  const name = item.key.split('/').pop() ?? item.key;
  return KEY_HAS_EXT.test(name) ? name : `${name}.${item.ext ?? 'jpg'}`;
}

function previewMarkup(item: ArchiveItem, emptyLabel: string, lazy = false): string {
  return imagePreviewMarkup(item, pt(item.title), emptyLabel, lazy);
}

/**
 * Miniatura de uma mídia da peça, principal ou auxiliar (#417); o alt (ou o nome do vídeo) é o
 * título (#384). O vídeo (#814) fica parado no 1º quadro, sem controles: só para reconhecer a peça.
 */
function imagePreviewMarkup(
  item: ArchiveImage,
  title: string,
  emptyLabel: string,
  lazy = false
): string {
  const src = previewSrc(item);
  if (!src) {
    return `<div class="board__media-empty">${escapeHtml(emptyLabel)}</div>`;
  }
  const alt = escapeHtml(title);
  const size = `width="${item.width}" height="${item.height}"`;
  if (isArchiveVideoKey(item.key)) {
    return `<video src="${escapeHtml(src)}" aria-label="${alt}" ${size} muted playsinline preload="metadata" data-preview-video></video>`;
  }
  const img = `<img src="${escapeHtml(src)}" alt="${alt}" ${size}${lazy ? ' loading="lazy"' : ''} />`;
  if (KEY_HAS_EXT.test(item.key)) {
    return img;
  }
  const stem = resolveMediaUrl(item.key);
  // Só os derivados que existem: uma <source> 404 quebra a imagem (#41).
  const sources = imageFormatsOf(item.formats)
    .map(
      (format) => `<source srcset="${escapeHtml(`${stem}.${format}`)}" type="image/${format}" />`
    )
    .join('\n    ');
  return `<picture>
    ${sources}
    ${img}
  </picture>`;
}

/**
 * Linha da tabela: seleção, Nº, Peça (miniatura, título e id), Data e Cliente. `selected` é a
 * peça aberta no modal; `checked`, marcada para a ação em lote.
 */
export function archiveRowMarkup(
  item: ArchiveItem,
  position: number,
  selected: boolean,
  checked: boolean
): string {
  const id = escapeHtml(item.id);
  const title = pt(item.title) || item.id;
  const date = item.date?.trim()
    ? escapeHtml(item.date)
    : '<span class="data-table__missing">sem data</span>';
  const client = item.client?.trim()
    ? escapeHtml(item.client)
    : '<span class="data-table__none">—</span>';
  return [
    `<tr class="data-table__row${selected ? ' is-selected' : ''}${checked ? ' is-bulk-selected' : ''}" data-item="${id}">`,
    `<td class="data-table__check"><input type="checkbox" data-action="bulk-toggle" data-id="${id}" aria-label="Selecionar ${escapeHtml(title)}"${checked ? ' checked' : ''} /></td>`,
    `<td class="data-table__num">${position}</td>`,
    pieceCellMarkup(item.id, title, previewMarkup(item, 'Sem arquivo', true)),
    `<td>${date}</td><td>${client}</td></tr>`,
  ].join('');
}

/** Modal da peça: arquivo, título, data, cliente, descrição e imagens auxiliares. */
export function archiveDialogMarkup(item: ArchiveItem, order: readonly string[]): string {
  const hasFile = Boolean(previewSrc(item));
  // Sem quebras de linha nem recuo dentro do markup: é texto que vai inteiro para o bundle.
  return [
    '<form class="dialog-form" data-dialog-form>',
    dialogHeadMarkup(ARCHIVE_DIALOG_TITLE_ID, pt(item.title) || item.id),
    dialogOrderMarkup(positionLabel(order, item.id), 'Apagar peça'),
    `<div class="dialog-form__preview" data-preview>${previewMarkup(item, 'Envie o arquivo')}</div>`,
    `<p class="edit-form__hint">Arquivo: <code data-file-name>${escapeHtml(fileName(item))}</code></p>`,
    `<label class="edit-form__label">${hasFile ? 'Trocar arquivo' : 'Enviar arquivo'}`,
    `<input type="file" accept="${ARCHIVE_FILE_ACCEPT}" data-field="file" /></label>`,
    localizedInputs('title', 'Título', item.title),
    '<label class="edit-form__label">Data',
    `<input type="text" data-field="date" value="${escapeHtml(item.date)}" /></label>`,
    '<label class="edit-form__label">Cliente',
    `<input type="text" data-field="client" value="${escapeHtml(item.client || '')}" /></label>`,
    descriptionFieldsMarkup(item),
    extraImagesMarkup(item, (image) =>
      imagePreviewMarkup(image, pt(item.title), 'Sem arquivo', true)
    ),
    `<p class="edit-form__hint">id: <code>${escapeHtml(item.id)}</code></p>`,
    dialogNavMarkup(DIALOG_STEP_BUTTONS),
    '</form>',
  ].join('');
}

/** O que impede o save antes de gravar: peça nova sem arquivo ou descrição longa demais (#417). */
function saveBlocker(current: ArchiveManifest): string | null {
  const items = current.order.map((id) => current.items[id]).filter(Boolean) as ArchiveItem[];
  if (items.some((item) => item.key.endsWith('/pending.jpg'))) {
    return 'Envie o arquivo de cada peça nova antes de salvar.';
  }
  if (items.some(hasDescriptionTooLong)) {
    return `A descrição passa de ${ARCHIVE_DESCRIPTION_MAX_LENGTH} caracteres. Encurte antes de salvar.`;
  }
  return null;
}

type Action = (target: HTMLElement) => void | Promise<void>;

/** Upload do Acervo no navegador: a rota do admin, o WebP do canvas e as medidas do arquivo. */
const ARCHIVE_MEDIA_DEPS: ArchiveMediaDeps = {
  upload: uploadMedia,
  encode: encodeWebp,
  readSize: (file, kind) => (kind === 'video' ? readVideoSize(file) : readImageSize(file)),
};

const ARCHIVE_COLUMNS = [
  { label: 'Seleção', className: 'data-table__check', hiddenLabel: true },
  { label: 'Nº', className: 'data-table__num' },
  { label: 'Peça' },
  { label: 'Data' },
  { label: 'Cliente' },
] as const;

export async function mountArchiveBoard(root: HTMLElement): Promise<void> {
  let manifest: ArchiveManifest | null = null;
  /** O que o R2 tinha na carga ou no último save: a base da contagem de alterações. */
  let baseline: ArchiveManifest | null = null;
  /** Versão do manifesto que esta aba carregou ou salvou por último (#93). */
  let baseVersion: BaseVersion = null;
  const janitor = createMediaJanitor(pruneMedia);
  /** Peça aberta no modal. */
  let selectedId: string | null = null;
  /** Linha que abriu o modal: o foco volta para ela ao fechar. */
  let openerId: string | null = null;
  let search = '';
  let filter: ArchiveFilter = 'all';
  let saving = false;
  let savedOnce = false;
  /** O que o último save deixou para o próximo refazer (`RetryPending`). */
  let retryPending: RetryPending = 'none';
  const bulkSelected = new Set<string>();
  /** Guias do Acervo (#380); montados no fim, depois do que o `snapshot` lê. */
  let guide: Guide | null = null;
  /** A última carga do catálogo falhou (os Guias dizem isso em vez de "carregando"). */
  let loadFailed = false;

  const listEl = requireEl(root, '[data-list]');
  const filtersEl = requireEl(root, '[data-filters]');
  const bulkBar = requireEl(root, '[data-bulk-bar]');
  const dialogBodyEl = requireEl(root, '[data-dialog-body]');
  // Fechar o modal (Esc, X, Concluir ou fundo) devolve o foco à linha que o abriu.
  const dialog = bindAdminDialog(requireEl<HTMLDialogElement>(root, '[data-piece-dialog]'), () => {
    const back = openerId;
    selectedId = null;
    openerId = null;
    dialogBodyEl.innerHTML = '';
    renderList();
    focusRow(listEl, back);
    guide?.sync();
  });
  const saveBtn = requireEl<HTMLButtonElement>(root, '[data-action="save"]');
  const saveStatus = requireEl(root, '[data-save-status]');
  const countEl = root.querySelector('[data-total-count]');
  const r2StatusEl = root.querySelector('[data-r2-status]');
  const searchInput = root.querySelector('[data-search-input]');

  const toast = (message: string, state: ToastState, durationMs?: number) =>
    showToast(root, message, state, durationMs);

  function changeCount(): number {
    return manifest && baseline ? countListChanges(baseline, manifest) : 0;
  }

  function syncSaveState() {
    lockFileInputs(root, saving);
    syncSaveControls(saveBtn, saveStatus, {
      changes: changeCount(),
      saving,
      loaded: Boolean(manifest),
      retryPending,
      savedOnce,
    });
  }

  function visibleIds(): string[] {
    const current = manifest;
    if (!current) {
      return [];
    }
    const q = search.trim().toLowerCase();
    return current.order.filter((id) => {
      const item = current.items[id];
      if (!item || !matchesArchiveFilter(item, filter)) {
        return false;
      }
      const haystack = [pt(item.title), item.date, item.client || '', item.id].join(' ');
      return !q || haystack.toLowerCase().includes(q);
    });
  }

  function renderFilters() {
    filtersEl.innerHTML = ARCHIVE_FILTERS.map(
      ({ id, label }) =>
        `<button type="button" class="archive__filter" data-action="filter" data-filter="${id}" aria-pressed="${id === filter}">${label} <span class="archive__filter-count" data-filter-count></span></button>`
    ).join('');
  }

  /** Só os números e o botão ativo: o botão com foco continua no lugar. */
  function syncFilters() {
    const counts = manifest ? archiveFilterCounts(manifest) : null;
    for (const button of filtersEl.querySelectorAll<HTMLElement>('[data-filter]')) {
      const id = button.dataset.filter;
      if (!isArchiveFilter(id)) {
        continue;
      }
      button.setAttribute('aria-pressed', String(id === filter));
      const count = button.querySelector('[data-filter-count]');
      if (count) {
        count.textContent = counts ? String(counts[id]) : '';
      }
    }
  }

  function syncBulkBar() {
    const count = bulkSelected.size;
    bulkBar.hidden = count === 0;
    requireEl(bulkBar, '[data-bulk-count]').textContent = selectedLabel(count);
    requireEl(bulkBar, '[data-action="bulk-delete"]').textContent = deletePiecesLabel(count);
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
      caption: 'Peças do Acervo, na ordem do catálogo',
      columns: ARCHIVE_COLUMNS,
      rows,
      emptyLabel: 'Nenhuma peça aqui.',
    });
  }

  /** A linha da peça `id`: a mesma na tabela inteira e na troca só da linha aberta (#593). */
  function rowMarkup(current: ArchiveManifest, id: string, position: number): string {
    const item = current.items[id] as ArchiveItem;
    return archiveRowMarkup(item, position, id === selectedId, bulkSelected.has(id));
  }

  /** Tudo o que depende da lista: tabela, filtros, seleção em lote, Salvar e o guia. */
  function refresh() {
    renderList();
    syncAfterList();
  }

  function syncAfterList() {
    syncFilters();
    syncBulkBar();
    syncSaveState();
    guide?.sync();
  }

  /**
   * O `refresh` de quem digita no modal (#593): troca só a linha da peça aberta, sem recriar as
   * miniaturas; se a edição a tirou do filtro ou da busca (ou a trouxe de volta), refaz a lista.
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
    syncAfterList();
  }

  function renderLoadError() {
    if (countEl) {
      countEl.textContent = '0';
    }
    listEl.innerHTML =
      '<div class="board__error">Não foi possível carregar o catálogo do R2. <button type="button" class="board__btn" data-action="retry">Tentar de novo</button></div>';
    syncFilters();
    syncSaveState();
  }

  /** Redesenha o modal e devolve o foco ao botão que a redesenhou (Anterior, Próxima). */
  function renderDialog(focusAction?: string) {
    const item = manifest && selectedId ? manifest.items[selectedId] : null;
    dialogBodyEl.innerHTML = item && manifest ? archiveDialogMarkup(item, manifest.order) : '';
    lockFileInputs(dialogBodyEl, saving);
    if (focusAction) {
      dialogBodyEl.querySelector<HTMLElement>(`[data-action="${focusAction}"]`)?.focus();
    }
  }

  function openPiece(id: string) {
    if (!manifest?.items[id]) {
      return;
    }
    selectedId = id;
    renderDialog();
    renderList();
    if (!dialog.isOpen) {
      openerId = id;
      dialog.open();
    }
    guide?.sync();
  }

  function removePieces(ids: string[]) {
    const current = manifest;
    if (!current) {
      return;
    }
    const removed = new Set(ids);
    const items = { ...current.items };
    for (const id of ids) {
      delete items[id];
      bulkSelected.delete(id);
    }
    manifest = { ...current, order: current.order.filter((id) => !removed.has(id)), items };
  }

  function movePiece(dir: -1 | 1) {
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
    const next = stepInDialog(manifest.order, visibleIds(), selectedId, dir, 'peça', toast);
    if (!next) {
      return;
    }
    selectedId = next;
    renderDialog(action);
    renderList();
    guide?.sync();
  }

  function addPiece() {
    if (!manifest) {
      return;
    }
    const taken = new Set(Object.keys(manifest.items));
    const id = uniqueId(`ph-${Date.now().toString(36)}`, taken);
    const item: ArchiveItem = {
      id,
      key: 'archive/pending.jpg',
      title: NEW_PIECE_TITLE,
      date: String(new Date().getFullYear()),
      width: 1,
      height: 1,
      ext: 'jpg',
    };
    manifest = {
      ...manifest,
      order: [id, ...manifest.order],
      items: { ...manifest.items, [id]: item },
    };
    refresh();
    openPiece(id);
    toast('Preencha os dados e envie o arquivo.', 'success');
  }

  function deleteOpenPiece() {
    const item = manifest && selectedId ? manifest.items[selectedId] : null;
    if (!manifest || !item) {
      return;
    }
    if (!window.confirm(`Apagar “${pt(item.title) || item.id}”?`)) {
      return;
    }
    // O foco volta para a linha visível que ficou no lugar da apagada (#427).
    openerId = rowAfterRemoval(manifest.order, visibleIds(), item.id);
    removePieces([item.id]);
    dialog.close();
    refresh();
    toast('Peça removida da lista. Salve para gravar.', 'success');
  }

  function deleteMarked() {
    const current = manifest;
    if (!current) {
      return;
    }
    const ids = [...bulkSelected].filter((id) => current.items[id]);
    if (ids.length === 0) {
      return;
    }
    const titles = ids.map((id) => pt(current.items[id]?.title ?? '') || id);
    const visible = new Set(visibleIds());
    const hidden = ids.filter((id) => !visible.has(id)).length;
    if (!window.confirm(bulkDeleteMessage(titles, hidden))) {
      return;
    }
    removePieces(ids);
    refresh();
    listEl.focus();
    toast('Peças removidas da lista. Salve para gravar.', 'success');
  }

  async function save() {
    const current = manifest;
    if (saving || !current) {
      return;
    }
    const blocker = saveBlocker(current);
    if (blocker) {
      toast(blocker, 'error');
      return;
    }
    saving = true;
    syncSaveState();
    const retry = await saveAndPrune(
      current,
      async (saved) => {
        parseArchiveManifest(saved);
        baseVersion = await putCatalog('archive', saved, baseVersion);
        baseline = saved;
        savedOnce = true;
      },
      (saved) => janitor.afterSave({ archive: saved }, { archive: manifest ?? saved }),
      toast
    );
    retryPending = retry ?? retryPending;
    saving = false;
    syncSaveState();
    guide?.sync();
  }

  async function replaceFile(item: ArchiveItem, file: File) {
    // Imagem: chave sem extensão, fallback e derivados no mesmo stem; vídeo (#814): a chave é o
    // objeto, sem `ext` nem `formats` (`uploadArchiveMedia`).
    const { media, uploaded } = await uploadArchiveMedia(file, item.id, ARCHIVE_MEDIA_DEPS);
    janitor.track(uploaded);
    applyArchiveMedia(item, media);
    if (item.id === selectedId) {
      requireEl(dialogBodyEl, '[data-preview]').innerHTML = previewMarkup(item, 'Envie o arquivo');
      requireEl(dialogBodyEl, '[data-file-name]').textContent = fileName(item);
    }
    refresh();
    toast('Arquivo enviado.', 'success');
  }

  /** Redesenha o modal aberto depois de mexer nas auxiliares (#417) e devolve o foco a `focus`. */
  function renderExtraImages(focus: string) {
    renderDialog();
    dialogBodyEl.querySelector<HTMLElement>(`[data-extra-images] ${focus}`)?.focus();
  }

  /** Auxiliar nova (#417; vídeo desde a #814): mesmo upload da principal, num stem próprio. */
  async function uploadExtraImage(item: ArchiveItem, file: File) {
    const { media, uploaded } = await uploadArchiveMedia(
      file,
      `${item.id}-aux`,
      ARCHIVE_MEDIA_DEPS
    );
    janitor.track(uploaded);
    addExtraImage(item, media);
    if (item.id === selectedId) {
      renderExtraImages('[data-field="extra-file"]');
    }
    refresh();
    toast(
      isArchiveVideoKey(media.key) ? 'Vídeo auxiliar enviado.' : 'Imagem auxiliar enviada.',
      'success'
    );
  }

  /** ↑ ↓ e Remover de uma auxiliar do modal aberto. */
  function editExtraImage(
    target: HTMLElement,
    edit: (item: ArchiveItem, index: number) => boolean
  ) {
    const item = manifest && selectedId ? manifest.items[selectedId] : null;
    const index = Number(target.dataset.index);
    if (!item || !Number.isInteger(index) || !edit(item, index)) {
      return;
    }
    const action = target.dataset.action;
    const moved = action === 'extra-up' ? index - 1 : index + 1;
    renderExtraImages(
      action === 'extra-remove'
        ? '[data-field="extra-file"]'
        : `[data-action="${action}"][data-index="${moved}"]`
    );
    refresh();
  }

  async function loadFromR2() {
    try {
      const raw = await fetchCatalogFromR2('archive');
      manifest = parseArchiveManifest(raw);
      baseline = structuredClone(manifest);
      baseVersion = await documentVersion(raw);
      janitor.reset({ archive: manifest });
      retryPending = 'none';
      loadFailed = false;
      setR2Status(r2StatusEl, true);
      refresh();
    } catch {
      manifest = null;
      baseline = null;
      selectedId = null;
      loadFailed = true;
      setR2Status(r2StatusEl, false);
      renderLoadError();
    }
  }

  const actions: Record<string, Action> = {
    select: (target) => openPiece(target.dataset.id ?? ''),
    filter: (target) => {
      const next = target.dataset.filter;
      if (isArchiveFilter(next)) {
        filter = next;
        refresh();
      }
    },
    'clear-selection': () => {
      bulkSelected.clear();
      refresh();
      listEl.focus();
    },
    'bulk-delete': deleteMarked,
    'move-up': () => movePiece(-1),
    'move-down': () => movePiece(1),
    prev: () => step(-1, 'prev'),
    next: () => step(1, 'next'),
    new: addPiece,
    delete: deleteOpenPiece,
    'extra-up': (target) =>
      editExtraImage(target, (item, index) => moveExtraImage(item, index, -1)),
    'extra-down': (target) =>
      editExtraImage(target, (item, index) => moveExtraImage(item, index, 1)),
    'extra-remove': (target) => editExtraImage(target, removeExtraImage),
    save,
  };

  root.addEventListener('click', (event) => {
    const el = event.target as HTMLElement;
    const target = el.closest('[data-action]');
    if (target instanceof HTMLElement) {
      const action = target.dataset.action ?? '';
      if (action === 'retry') {
        void loadFromR2();
      } else if (manifest && actions[action]) {
        void actions[action](target);
      }
      return;
    }
    // A linha inteira abre a peça (menos a célula da caixa); o botão da coluna Peça é o caminho
    // do teclado.
    const row = el.closest('tr[data-item]');
    if (row instanceof HTMLElement && row.dataset.item && !el.closest('.data-table__check')) {
      openPiece(row.dataset.item);
    }
  });

  dialogBodyEl.addEventListener('submit', (event) => event.preventDefault());

  /** Edição de um campo do modal; devolve se o título PT mudou. */
  function applyField(item: ArchiveItem, name: string | undefined, value: string): boolean {
    if (name === 'title') {
      item.title = setLocalized(item.title, 'pt', value);
      return true;
    }
    if (name === 'title-en') {
      item.title = setLocalized(item.title, 'en', value);
    } else if (name === 'date') {
      item.date = value;
    } else if (name === 'client') {
      // Vazio sai do documento: apagar o que se digitou volta a "sem alterações".
      if (value) {
        item.client = value;
      } else {
        delete item.client;
      }
    }
    return false;
  }

  /** Descrição PT/EN do modal (#417): grava, atualiza o contador e o Salvar. */
  function onDescriptionInput(field: HTMLTextAreaElement) {
    const item = selectedId && manifest ? manifest.items[selectedId] : null;
    const name = field.dataset.field;
    if (item && isDescriptionField(name)) {
      applyDescription(item, DESCRIPTION_FIELDS[name], field.value);
      syncDescriptionCount(field);
      refreshOpenRow();
    }
  }

  /** Arquivo principal ou auxiliar escolhido no modal. */
  async function onFileChange(field: HTMLInputElement) {
    const isExtra = field.dataset.field === 'extra-file';
    const file = field.dataset.field === 'file' || isExtra ? field.files?.[0] : undefined;
    const item = selectedId && manifest ? manifest.items[selectedId] : null;
    if (!file || !item) {
      return;
    }
    try {
      await withUploadIndicator(field, [file], () =>
        isExtra ? uploadExtraImage(item, file) : replaceFile(item, file)
      );
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Falha no upload.', 'error');
    }
  }

  root.addEventListener('input', (event) => {
    const field = event.target;
    if (field instanceof HTMLTextAreaElement) {
      onDescriptionInput(field);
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
    if (!item || !field.dataset.field) {
      return;
    }
    if (applyField(item, field.dataset.field, field.value)) {
      const heading = dialogBodyEl.querySelector('[data-dialog-title]');
      if (heading) {
        heading.textContent = pt(item.title) || item.id;
      }
    }
    refreshOpenRow();
  });

  root.addEventListener('change', async (event) => {
    const field = event.target;
    if (!(field instanceof HTMLInputElement)) {
      return;
    }
    if (field.dataset.action === 'bulk-toggle' && field.dataset.id) {
      const id = field.dataset.id;
      if (field.checked !== bulkSelected.has(id)) {
        toggleInSet(bulkSelected, id);
      }
      field.closest('tr')?.classList.toggle('is-bulk-selected', bulkSelected.has(id));
      syncBulkBar();
      return;
    }
    await onFileChange(field);
  });

  if (searchInput instanceof HTMLInputElement) {
    searchInput.value = '';
  }

  /** Abre a primeira peça visível do filtro que o guia ligou (o "Abrir uma" dos Guias). */
  function openFirstOf(next: ArchiveFilter) {
    filter = next;
    refresh();
    const first = visibleIds()[0];
    if (first) {
      openPiece(first);
    } else {
      toast('Nenhuma peça para abrir neste filtro.', 'error');
    }
  }

  guide = mountGuide(root, ARCHIVE_GUIDE, {
    snapshot: () =>
      manifest && baseline
        ? {
            manifest,
            baseline,
            selectedId,
            changes: changeCount(),
            // Salvando conta como pendente: o `baseline` muda antes do reindex terminar, e um
            // `sync` nessa janela não pode dar o guia por pronto.
            savePending: saving || retryPending !== 'none',
            dialogOpen: dialog.isOpen,
          }
        : null,
    loadFailed: () => loadFailed,
    onStart: (task) => {
      const taskFilter = guideTask(task).filter;
      if (taskFilter) {
        filter = taskFilter;
        refresh();
      }
    },
    openPiece,
    openFirst: (task) => openFirstOf(guideTask(task).filter ?? 'all'),
  });

  bindBrokenImageFallback(listEl);
  bindBrokenImageFallback(dialogBodyEl);

  renderFilters();
  syncBulkBar();
  syncSaveState();
  await loadFromR2();
}
