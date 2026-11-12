import {
  type ArchiveItem,
  type ArchiveManifest,
  imageFormatsOf,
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
  reindexDatabase,
  uploadMedia,
} from '@lib/admin-api';
import {
  ARCHIVE_FILTERS,
  type ArchiveFilter,
  archiveFilterCounts,
  countArchiveChanges,
  deletePiecesLabel,
  isArchiveFilter,
  matchesArchiveFilter,
  neighborId,
  positionLabel,
  saveLabel,
  selectedLabel,
  unsavedLabel,
} from '@lib/archive-table';
import {
  escapeHtml,
  leftoverMediaToast,
  localizedInputs,
  moveId,
  SAVED_TOAST,
  showToast,
  toggleInSet,
  uniqueId,
} from '@lib/board-ui';
import { documentVersion } from '@lib/document-version';
import { createMediaJanitor } from '@lib/media-janitor';
import { archiveExtFromFile, readImageSize, versionedObjectStem } from '@lib/media-keys';
import { encodeWebp, uploadStill } from '@lib/still-upload';
import { reindexAfterSave } from './index-update';

/** Tabela e busca seguem o português (ADR 013). */
const pt = (value: LocalizedText) => localize(value, 'pt');

function requireEl<T extends HTMLElement = HTMLElement>(root: HTMLElement, selector: string): T {
  const el = root.querySelector(selector);
  if (!(el instanceof HTMLElement)) {
    throw new Error(`Falta ${selector} no quadro do Acervo`);
  }
  return el as T;
}

const KEY_HAS_EXT = /\.[a-z0-9]{2,5}$/i;

function previewSrc(item: ArchiveItem): string {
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
  const src = previewSrc(item);
  if (!src) {
    return `<div class="board__card-empty">${emptyLabel}</div>`;
  }
  // O alt é sempre o título (#384).
  const alt = escapeHtml(pt(item.title));
  const size = `width="${item.width}" height="${item.height}"`;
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

function bindBrokenImageFallback(host: HTMLElement) {
  if (host.dataset.imgErrorBound === 'true') {
    return;
  }
  host.dataset.imgErrorBound = 'true';
  host.addEventListener(
    'error',
    (event) => {
      const target = event.target;
      if (!(target instanceof HTMLImageElement)) {
        return;
      }
      // Ignora a falha especulativa de uma <source>; só troca um <img> que terminou quebrado.
      if (!target.complete || target.naturalWidth > 0) {
        return;
      }
      const empty = document.createElement('div');
      empty.className = 'board__card-empty';
      empty.textContent = 'Falha ao carregar';
      const replace = target.closest('picture') ?? target;
      replace.replaceWith(empty);
    },
    { capture: true }
  );
}

function rowMarkup(item: ArchiveItem, position: number, classes: string, checked: boolean) {
  const id = escapeHtml(item.id);
  const title = escapeHtml(pt(item.title) || item.id);
  const date = item.date?.trim()
    ? escapeHtml(item.date)
    : '<span class="archive-table__missing">sem data</span>';
  const client = item.client?.trim()
    ? escapeHtml(item.client)
    : '<span class="archive-table__none">—</span>';
  return `<tr class="archive-table__row${classes}" data-item="${id}">
      <td class="archive-table__check"><input type="checkbox" data-action="bulk-toggle" data-id="${id}" aria-label="Selecionar ${title}"${checked ? ' checked' : ''} /></td>
      <td class="archive-table__num">${position}</td>
      <td><button type="button" class="archive-table__piece" data-action="select" data-id="${id}">
        <span class="archive-table__thumb">${previewMarkup(item, 'Sem arquivo', true)}</span>
        <span class="archive-table__name"><span class="archive-table__title" data-item-title>${title}</span><span class="archive-table__id">${id}</span></span>
      </button></td>
      <td>${date}</td>
      <td>${client}</td>
    </tr>`;
}

function inspectorMarkup(item: ArchiveItem, order: readonly string[]): string {
  const title = escapeHtml(pt(item.title) || item.id);
  return `<form class="inspector archive-dialog__form" data-inspector-form>
      <header class="archive-dialog__head">
        <h2 id="archive-dialog-title" data-dialog-title>${title}</h2>
        <button type="button" class="archive-dialog__x" data-action="close" aria-label="Fechar">×</button>
      </header>
      <div class="archive-dialog__order">
        <span data-position>${positionLabel(order, item.id)}</span>
        <button type="button" class="board__btn" data-action="move-up" aria-label="Mover para cima">↑</button>
        <button type="button" class="board__btn" data-action="move-down" aria-label="Mover para baixo">↓</button>
        <button type="button" class="board__btn board__btn--danger" data-action="delete">Apagar peça</button>
      </div>
      <div class="inspector__preview" data-preview>${previewMarkup(item, 'Envie o arquivo')}</div>
      <p class="inspector__hint">Arquivo: <code data-file-name>${escapeHtml(fileName(item))}</code></p>
      <label class="inspector__label">Trocar arquivo
        <input type="file" accept="image/jpeg,image/png,image/webp,image/avif" data-field="file" />
      </label>
      ${localizedInputs('title', 'Título', item.title)}
      <label class="inspector__label">Data
        <input type="text" data-field="date" value="${escapeHtml(item.date)}" />
      </label>
      <label class="inspector__label">Cliente
        <input type="text" data-field="client" value="${escapeHtml(item.client || '')}" />
      </label>
      <p class="inspector__hint">id: <code>${escapeHtml(item.id)}</code></p>
      <footer class="archive-dialog__nav">
        <button type="button" class="board__btn" data-action="prev">Anterior</button>
        <button type="button" class="board__btn" data-action="next">Próxima</button>
        <button type="button" class="board__btn archive-dialog__done" data-action="close">Concluir</button>
      </footer>
    </form>`;
}

type Action = (target: HTMLElement) => void | Promise<void>;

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
  /** Save que entrou com arquivos antigos no bucket: o Salvar fica ligado para tentar de novo. */
  let pendingPrune = false;
  const bulkSelected = new Set<string>();

  const listEl = requireEl(root, '[data-list]');
  const filtersEl = requireEl(root, '[data-filters]');
  const bulkBar = requireEl(root, '[data-bulk-bar]');
  const dialogEl = requireEl<HTMLDialogElement>(root, '[data-piece-dialog]');
  const inspectorEl = requireEl(root, '[data-inspector]');
  const saveBtn = requireEl<HTMLButtonElement>(root, '[data-action="save"]');
  const saveStatus = requireEl(root, '[data-save-status]');
  const toastEl = requireEl(root, '[data-toast]');
  const countEl = root.querySelector('[data-total-count]');
  const r2StatusEl = root.querySelector('[data-r2-status]');
  const searchInput = root.querySelector('[data-search-input]');

  /** O toast fica na camada de cima (popover), acima do modal aberto. */
  function toast(message: string, durationMs?: number) {
    if (typeof toastEl.showPopover === 'function') {
      if (toastEl.matches(':popover-open')) {
        toastEl.hidePopover();
      }
      toastEl.showPopover();
    }
    showToast(root, message, durationMs);
  }

  function setR2Status(connected: boolean) {
    if (!(r2StatusEl instanceof HTMLElement)) {
      return;
    }
    r2StatusEl.textContent = connected ? 'R2 conectado' : 'R2 off';
    r2StatusEl.classList.toggle('is-connected', connected);
  }

  function changeCount(): number {
    return manifest && baseline ? countArchiveChanges(baseline, manifest) : 0;
  }

  function syncSaveState() {
    const changes = changeCount();
    saveBtn.disabled = saving || !manifest || (changes === 0 && !pendingPrune);
    saveBtn.textContent = saveLabel(changes);
    let status = savedOnce ? 'Alterações salvas.' : 'Sem alterações.';
    if (changes > 0) {
      status = unsavedLabel(changes);
    }
    saveStatus.textContent = manifest ? status : '';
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
      .map((id) => {
        const item = current.items[id] as ArchiveItem;
        const classes =
          (id === selectedId ? ' is-selected' : '') +
          (bulkSelected.has(id) ? ' is-bulk-selected' : '');
        return rowMarkup(item, position.get(id) ?? 0, classes, bulkSelected.has(id));
      })
      .join('');
    const empty = '<tr><td colspan="5" class="archive-table__empty">Nenhuma peça aqui.</td></tr>';
    listEl.innerHTML = `<table class="archive-table">
      <caption class="visually-hidden">Peças do Acervo, na ordem do catálogo</caption>
      <thead><tr>
        <th scope="col" class="archive-table__check"><span class="visually-hidden">Seleção</span></th>
        <th scope="col" class="archive-table__num">Nº</th>
        <th scope="col">Peça</th>
        <th scope="col">Data</th>
        <th scope="col">Cliente</th>
      </tr></thead>
      <tbody>${rows || empty}</tbody>
    </table>`;
  }

  /** Tudo o que depende da lista: tabela, filtros, seleção em lote e Salvar. */
  function refresh() {
    renderList();
    syncFilters();
    syncBulkBar();
    syncSaveState();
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

  /** Redesenha a ficha e devolve o foco ao botão que a redesenhou (Anterior, Próxima). */
  function renderInspector(focusAction?: string) {
    const item = manifest && selectedId ? manifest.items[selectedId] : null;
    inspectorEl.innerHTML = item && manifest ? inspectorMarkup(item, manifest.order) : '';
    if (focusAction) {
      inspectorEl.querySelector<HTMLElement>(`[data-action="${focusAction}"]`)?.focus();
    }
  }

  function openPiece(id: string) {
    if (!manifest?.items[id]) {
      return;
    }
    selectedId = id;
    renderInspector();
    renderList();
    if (!dialogEl.open) {
      openerId = id;
      dialogEl.showModal();
    }
  }

  function focusRow(id: string | null) {
    const button = id
      ? listEl.querySelector<HTMLElement>(`[data-item="${CSS.escape(id)}"] [data-action="select"]`)
      : null;
    (button ?? listEl).focus();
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
    const next = moveId(manifest.order, selectedId, dir);
    if (next === manifest.order) {
      return;
    }
    manifest = { ...manifest, order: next };
    const position = inspectorEl.querySelector('[data-position]');
    if (position) {
      position.textContent = positionLabel(next, selectedId);
    }
    refresh();
    toast('Ordem atualizada.');
  }

  function step(dir: -1 | 1, action: string) {
    if (!manifest || !selectedId) {
      return;
    }
    const next = neighborId(manifest.order, new Set(visibleIds()), selectedId, dir);
    if (!next) {
      toast(dir < 0 ? 'Esta é a primeira peça da lista.' : 'Esta é a última peça da lista.');
      return;
    }
    selectedId = next;
    renderInspector(action);
    renderList();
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
      title: 'Nova peça',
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
    toast('Preencha os dados e envie o arquivo.');
  }

  function deleteOpenPiece() {
    const item = manifest && selectedId ? manifest.items[selectedId] : null;
    if (!manifest || !item) {
      return;
    }
    if (!window.confirm(`Apagar “${pt(item.title) || item.id}”?`)) {
      return;
    }
    // O foco volta para a peça que ficou no lugar da apagada.
    const order = manifest.order;
    openerId = order[order.indexOf(item.id) + 1] ?? order[order.indexOf(item.id) - 1] ?? null;
    removePieces([item.id]);
    dialogEl.close();
    refresh();
    toast('Peça removida da lista. Salve para gravar.');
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
    const extra = titles.length > 8 ? `\n… e mais ${titles.length - 8}` : '';
    if (
      !window.confirm(
        `${deletePiecesLabel(ids.length)}?\n\n${titles.slice(0, 8).join('\n')}${extra}`
      )
    ) {
      return;
    }
    removePieces(ids);
    refresh();
    listEl.focus();
    toast('Peças removidas da lista. Salve para gravar.');
  }

  async function save() {
    const current = manifest;
    if (saving || !current) {
      return;
    }
    if (current.order.some((id) => current.items[id]?.key.endsWith('/pending.jpg'))) {
      toast('Envie o arquivo de cada peça nova antes de salvar.');
      return;
    }
    saving = true;
    syncSaveState();
    try {
      parseArchiveManifest(current);
      baseVersion = await putCatalog('archive', current, baseVersion);
      baseline = structuredClone(current);
      savedOnce = true;
      // A lista já está no R2: se o índice falhar, o toast diz isso e o motivo (#204).
      await reindexAfterSave(reindexDatabase);
      // Só depois do documento novo gravado: o que saiu dele sai do bucket.
      const leftover = await janitor.afterSave({ archive: current });
      pendingPrune = leftover.length > 0;
      toast(
        leftover.length ? leftoverMediaToast(leftover) : SAVED_TOAST,
        leftover.length ? 10000 : undefined
      );
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Falha ao salvar.');
    } finally {
      saving = false;
      syncSaveState();
    }
  }

  async function replaceFile(item: ArchiveItem, file: File) {
    // Chave sem extensão (convenção do Acervo); fallback e derivados no mesmo stem.
    const stem = versionedObjectStem('archive', item.id);
    const ext = archiveExtFromFile(file);
    const size = await readImageSize(file);
    const formats = await uploadStill(file, stem, ext, {
      upload: uploadMedia,
      encode: encodeWebp,
    });
    janitor.track(`${stem}.${ext}`);
    item.key = stem;
    item.width = size.width;
    item.height = size.height;
    item.ext = ext;
    item.formats = formats;
    if (item.id === selectedId) {
      requireEl(inspectorEl, '[data-preview]').innerHTML = previewMarkup(item, 'Envie o arquivo');
      requireEl(inspectorEl, '[data-file-name]').textContent = fileName(item);
    }
    refresh();
    toast('Arquivo enviado.');
  }

  async function loadFromR2() {
    try {
      const raw = await fetchCatalogFromR2('archive');
      manifest = parseArchiveManifest(raw);
      baseline = structuredClone(manifest);
      baseVersion = await documentVersion(raw);
      janitor.reset({ archive: manifest });
      pendingPrune = false;
      setR2Status(true);
      refresh();
    } catch {
      manifest = null;
      baseline = null;
      selectedId = null;
      setR2Status(false);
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
    close: () => dialogEl.close(),
    new: addPiece,
    delete: deleteOpenPiece,
    save,
  };

  root.addEventListener('click', (event) => {
    const el = event.target as HTMLElement;
    // Clique no fundo escuro, fora da ficha, fecha o modal.
    if (el === dialogEl) {
      dialogEl.close();
      return;
    }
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
    if (row instanceof HTMLElement && row.dataset.item && !el.closest('.archive-table__check')) {
      openPiece(row.dataset.item);
    }
  });

  dialogEl.addEventListener('close', () => {
    const back = openerId;
    selectedId = null;
    openerId = null;
    inspectorEl.innerHTML = '';
    renderList();
    focusRow(back);
  });

  inspectorEl.addEventListener('submit', (event) => event.preventDefault());

  /** Edição de um campo da ficha; devolve se o título PT mudou. */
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

  root.addEventListener('input', (event) => {
    const field = event.target;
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
      const heading = inspectorEl.querySelector('[data-dialog-title]');
      if (heading) {
        heading.textContent = pt(item.title) || item.id;
      }
    }
    refresh();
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
    const file = field.dataset.field === 'file' ? field.files?.[0] : undefined;
    const item = selectedId && manifest ? manifest.items[selectedId] : null;
    if (!file || !item) {
      return;
    }
    try {
      await replaceFile(item, file);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Falha no upload.');
    }
  });

  if (searchInput instanceof HTMLInputElement) {
    searchInput.value = '';
  }

  bindBrokenImageFallback(listEl);
  bindBrokenImageFallback(inspectorEl);

  renderFilters();
  syncBulkBar();
  syncSaveState();
  await loadFromR2();
}
