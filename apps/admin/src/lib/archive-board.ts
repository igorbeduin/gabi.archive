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
  bulkDeleteLabel,
  clearSelection,
  escapeHtml,
  leftoverMediaToast,
  localizedInputs,
  moveId,
  SAVED_TOAST,
  selectVisible,
  showToast,
  toggleInSet,
  uniqueId,
} from '@lib/board-ui';
import { documentVersion } from '@lib/document-version';
import { createMediaJanitor } from '@lib/media-janitor';
import { archiveExtFromFile, readImageSize, versionedObjectStem } from '@lib/media-keys';
import { encodeWebp, uploadStill } from '@lib/still-upload';
import { reindexAfterSave } from './index-update';

/** Card, busca e preenchimento automático do alt seguem o português (ADR 013). */
const pt = (value: LocalizedText) => localize(value, 'pt');

function requireEl(root: HTMLElement, selector: string): HTMLElement {
  const el = root.querySelector(selector);
  if (!(el instanceof HTMLElement)) {
    throw new Error(`Missing ${selector}`);
  }
  return el;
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

function previewMarkup(item: ArchiveItem, emptyLabel: string): string {
  const src = previewSrc(item);
  if (!src) {
    return `<div class="board__card-empty">${emptyLabel}</div>`;
  }
  const alt = escapeHtml(pt(item.alt) || pt(item.title));
  const img = `<img src="${escapeHtml(src)}" alt="${alt}" />`;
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
      // Skip speculative <picture> source failures; only replace a finished broken img.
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

export async function mountArchiveBoard(root: HTMLElement): Promise<void> {
  let manifest: ArchiveManifest | null = null;
  /** Versão do manifesto que esta aba carregou ou salvou por último (#93). */
  let baseVersion: BaseVersion = null;
  const janitor = createMediaJanitor(pruneMedia);
  let selectedId: string | null = null;
  let search = '';
  let dirty = false;
  let saving = false;
  const bulkSelected = new Set<string>();

  const listEl = requireEl(root, '[data-list]');
  const inspectorEl = requireEl(root, '[data-inspector]');
  const countEl = root.querySelector('[data-total-count]');
  const r2StatusEl = root.querySelector('[data-r2-status]');
  const searchInput = root.querySelector('[data-search-input]');
  const saveBtn = root.querySelector('[data-action="save"]');

  function setR2Status(connected: boolean) {
    if (!(r2StatusEl instanceof HTMLElement)) {
      return;
    }
    r2StatusEl.textContent = connected ? 'R2 Conectado' : 'R2 off';
    r2StatusEl.classList.toggle('is-connected', connected);
  }

  function renderLoadError() {
    if (countEl) {
      countEl.textContent = '0';
    }
    listEl.innerHTML =
      '<div class="board__error">Não foi possível carregar o catálogo do R2. <button type="button" class="board__btn" data-action="retry">Tentar de novo</button></div>';
    inspectorEl.innerHTML = '';
  }

  function markDirty(next = true) {
    dirty = next;
    if (saveBtn instanceof HTMLButtonElement) {
      saveBtn.disabled = saving || !dirty;
    }
  }

  function syncBulkToolbar() {
    const bulkDeleteBtn = root.querySelector('[data-action="bulk-delete"]');
    if (bulkDeleteBtn instanceof HTMLButtonElement) {
      bulkDeleteBtn.disabled = bulkSelected.size === 0;
      bulkDeleteBtn.textContent = bulkDeleteLabel(bulkSelected.size);
    }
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
      if (!q) {
        return true;
      }
      return [pt(item.title), item.date, item.client || '', item.id, pt(item.alt)]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }

  function renderList() {
    const current = manifest;
    if (!current) {
      return;
    }
    const ids = visibleIds();
    if (countEl) {
      countEl.textContent = String(current.order.length);
    }

    listEl.innerHTML = ids
      .map((id) => {
        const item = current.items[id];
        if (!item) {
          return '';
        }
        const selected = id === selectedId ? ' is-selected' : '';
        const bulkClass = bulkSelected.has(id) ? ' is-bulk-selected' : '';
        const title = pt(item.title) || item.id;
        return `<article class="board__card${selected}${bulkClass}" data-item="${escapeHtml(id)}">
          <input type="checkbox" class="board__card-check" data-action="bulk-toggle" data-id="${escapeHtml(id)}" aria-label="Selecionar ${escapeHtml(title)}"${bulkSelected.has(id) ? ' checked' : ''} />
          <button type="button" class="board__card-hit" data-action="select" data-id="${escapeHtml(id)}">
            ${previewMarkup(item, 'Sem arquivo')}
            <h2 class="board__card-title" data-item-title>${escapeHtml(pt(item.title) || item.id)}</h2>
            <p class="board__card-meta">${escapeHtml(item.date || '')}</p>
          </button>
          <div class="board__card-actions">
            <button type="button" data-action="move-up" data-id="${escapeHtml(id)}" aria-label="Mover para cima">↑</button>
            <button type="button" data-action="move-down" data-id="${escapeHtml(id)}" aria-label="Mover para baixo">↓</button>
          </div>
        </article>`;
      })
      .join('');
    syncBulkToolbar();
  }

  function renderInspector() {
    if (!manifest) {
      inspectorEl.innerHTML = '';
      return;
    }
    const item = selectedId ? manifest.items[selectedId] : null;
    if (!item) {
      inspectorEl.innerHTML = `<div class="inspector__empty" data-inspector-empty>
        <p>Selecione um item ou crie um novo.</p>
      </div>`;
      return;
    }

    inspectorEl.innerHTML = `<form class="inspector" data-inspector-form>
      <div class="inspector__preview">
        ${previewMarkup(item, 'Envie o arquivo')}
      </div>
      <label class="inspector__label">Arquivo
        <input type="file" accept="image/jpeg,image/png,image/webp,image/avif" data-field="file" />
      </label>
      ${localizedInputs('title', 'Título', item.title)}
      <label class="inspector__label">Data
        <input type="text" data-field="date" value="${escapeHtml(item.date)}" />
      </label>
      <label class="inspector__label">Cliente
        <input type="text" data-field="client" value="${escapeHtml(item.client || '')}" />
      </label>
      ${localizedInputs('alt', 'Alt', item.alt)}
      <p class="inspector__hint">id: <code>${escapeHtml(item.id)}</code></p>
      <button type="button" class="board__btn board__btn--danger" data-action="delete">Apagar</button>
    </form>`;
  }

  function select(id: string | null) {
    selectedId = id;
    renderList();
    renderInspector();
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
    if (!pt(item.alt)) {
      item.alt = setLocalized(item.alt, 'pt', pt(item.title));
    }
    markDirty();
    renderList();
    renderInspector();
    showToast(root, 'Arquivo enviado.');
  }

  async function loadFromR2() {
    try {
      const raw = await fetchCatalogFromR2('archive');
      manifest = parseArchiveManifest(raw);
      baseVersion = await documentVersion(raw);
      janitor.reset({ archive: manifest });
      setR2Status(true);
      markDirty(false);
      renderList();
      renderInspector();
    } catch {
      manifest = null;
      selectedId = null;
      setR2Status(false);
      renderLoadError();
    }
  }

  root.addEventListener('click', async (event) => {
    const target = (event.target as HTMLElement).closest('[data-action]');
    if (!(target instanceof HTMLElement)) {
      return;
    }
    const action = target.dataset.action;
    if (action === 'retry') {
      await loadFromR2();
      return;
    }
    if (!manifest) {
      return;
    }
    const id = target.dataset.id || selectedId;

    if (action === 'select' && id) {
      select(id);
      return;
    }

    if (action === 'bulk-toggle') {
      return;
    }

    if (action === 'select-visible') {
      selectVisible(bulkSelected, visibleIds());
      renderList();
      return;
    }

    if (action === 'clear-selection') {
      clearSelection(bulkSelected);
      renderList();
      return;
    }

    if (action === 'bulk-delete') {
      const current = manifest;
      if (!current) {
        return;
      }
      const ids = [...bulkSelected].filter((entry) => current.items[entry]);
      if (ids.length === 0) {
        return;
      }
      const titles = ids.map(
        (entry) => (current.items[entry] && pt(current.items[entry].title)) || entry
      );
      const heading = ids.length === 1 ? 'Apagar 1 item?' : `Apagar ${ids.length} itens?`;
      const preview = titles.slice(0, 8).join('\n');
      const extra = titles.length > 8 ? `\n… e mais ${titles.length - 8}` : '';
      if (!window.confirm(`${heading}\n\n${preview}${extra}`)) {
        return;
      }
      const items = { ...current.items };
      for (const entry of ids) {
        const item = items[entry];
        if (!item) {
          continue;
        }
        delete items[entry];
        bulkSelected.delete(entry);
      }
      const removed = new Set(ids);
      manifest = {
        ...current,
        order: current.order.filter((entry) => !removed.has(entry)),
        items,
      };
      markDirty();
      if (selectedId && removed.has(selectedId)) {
        select(null);
      } else {
        renderList();
        renderInspector();
      }
      showToast(root, 'Itens removidos da lista. Salve para persistir.');
      return;
    }

    if (action === 'move-up' || action === 'move-down') {
      if (!id) {
        return;
      }
      const next = moveId(manifest.order, id, action === 'move-up' ? -1 : 1);
      if (next === manifest.order) {
        return;
      }
      manifest = { ...manifest, order: next };
      markDirty();
      renderList();
      showToast(root, 'Ordem atualizada.');
      return;
    }

    if (action === 'new') {
      const taken = new Set(Object.keys(manifest.items));
      const id = uniqueId(`ph-${Date.now().toString(36)}`, taken);
      const item: ArchiveItem = {
        id,
        key: 'archive/pending.jpg',
        alt: '',
        title: 'Novo item',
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
      markDirty();
      select(id);
      showToast(root, 'Preencha os dados e envie o arquivo.');
      return;
    }

    if (action === 'delete' && selectedId) {
      const item = manifest.items[selectedId];
      if (!item) {
        return;
      }
      if (!window.confirm(`Apagar “${pt(item.title) || item.id}”?`)) {
        return;
      }
      const items = { ...manifest.items };
      delete items[selectedId];
      bulkSelected.delete(selectedId);
      manifest = {
        ...manifest,
        order: manifest.order.filter((entry) => entry !== selectedId),
        items,
      };
      markDirty();
      select(null);
      showToast(root, 'Item removido da lista. Salve para persistir.');
      return;
    }

    if (action === 'save') {
      if (saving) {
        return;
      }
      const current = manifest;
      if (!current) {
        return;
      }
      const missingFile = current.order.some((entry) =>
        current.items[entry]?.key.endsWith('/pending.jpg')
      );
      if (missingFile) {
        showToast(root, 'Envie o arquivo de cada item novo antes de salvar.');
        return;
      }
      saving = true;
      markDirty(dirty);
      try {
        parseArchiveManifest(current);
        baseVersion = await putCatalog('archive', current, baseVersion);
        // A lista já está no R2: se o índice falhar, o toast diz isso e o motivo (#204).
        await reindexAfterSave(reindexDatabase);
        // Só depois do documento novo gravado: o que saiu dele sai do bucket.
        const leftover = await janitor.afterSave({ archive: current });
        markDirty(leftover.length > 0);
        renderList();
        showToast(
          root,
          leftover.length ? leftoverMediaToast(leftover) : SAVED_TOAST,
          leftover.length ? 10000 : undefined
        );
      } catch (err) {
        showToast(root, err instanceof Error ? err.message : 'Falha ao salvar.');
      } finally {
        saving = false;
        markDirty(dirty);
      }
    }
  });

  root.addEventListener('input', (event) => {
    const field = event.target;
    if (!(field instanceof HTMLInputElement)) {
      return;
    }

    if (field.matches('[data-search-input]')) {
      search = field.value;
      renderList();
      return;
    }

    const item = selectedId && manifest ? manifest.items[selectedId] : null;
    if (!item) {
      return;
    }

    const name = field.dataset.field;
    if (name === 'title') {
      item.title = setLocalized(item.title, 'pt', field.value);
      if (!pt(item.alt)) {
        item.alt = setLocalized(item.alt, 'pt', field.value);
      }
      markDirty();
      const titleNode = listEl.querySelector(`[data-item="${item.id}"] [data-item-title]`);
      if (titleNode) {
        titleNode.textContent = pt(item.title);
      }
      return;
    }
    if (name === 'date') {
      item.date = field.value;
      markDirty();
      return;
    }
    if (name === 'client') {
      item.client = field.value;
      markDirty();
      return;
    }
    if (name === 'alt') {
      item.alt = setLocalized(item.alt, 'pt', field.value);
      markDirty();
      return;
    }
    if (name === 'title-en') {
      item.title = setLocalized(item.title, 'en', field.value);
      markDirty();
      return;
    }
    if (name === 'alt-en') {
      item.alt = setLocalized(item.alt, 'en', field.value);
      markDirty();
      return;
    }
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
      const card = listEl.querySelector(`[data-item="${CSS.escape(id)}"]`);
      card?.classList.toggle('is-bulk-selected', bulkSelected.has(id));
      syncBulkToolbar();
      return;
    }

    if (field.dataset.field !== 'file') {
      return;
    }
    const file = field.files?.[0];
    const item = selectedId && manifest ? manifest.items[selectedId] : null;
    if (!file || !item) {
      return;
    }
    try {
      await replaceFile(item, file);
    } catch (err) {
      showToast(root, err instanceof Error ? err.message : 'Falha no upload.');
    }
  });

  if (searchInput instanceof HTMLInputElement) {
    searchInput.value = '';
  }

  bindBrokenImageFallback(listEl);
  bindBrokenImageFallback(inspectorEl);

  markDirty(false);
  await loadFromR2();
}
