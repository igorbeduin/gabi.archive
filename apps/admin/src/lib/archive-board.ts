import {
  type ArchiveItem,
  type ArchiveManifest,
  parseArchiveManifest,
  resolveMediaImageUrl,
  resolveMediaUrl,
} from '@gabi/catalog';
import { deleteObject, fetchCatalogFromR2, putCatalog, uploadMedia } from '@lib/admin-api';
import { escapeHtml, moveId, showToast, uniqueId } from '@lib/board-ui';
import { archiveExtFromFile, readImageSize, versionedObjectKey } from '@lib/media-keys';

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
  const alt = escapeHtml(item.alt || item.title);
  const img = `<img src="${escapeHtml(src)}" alt="${alt}" />`;
  if (KEY_HAS_EXT.test(item.key)) {
    return img;
  }
  const stem = resolveMediaUrl(item.key);
  return `<picture>
    <source srcset="${escapeHtml(`${stem}.avif`)}" type="image/avif" />
    <source srcset="${escapeHtml(`${stem}.webp`)}" type="image/webp" />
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
  const ssgNode = root.querySelector('[data-ssg-manifest]');
  const fallback = parseArchiveManifest(JSON.parse(ssgNode?.textContent || '{}'));

  let source: 'r2' | 'ssg' = 'ssg';
  let manifest: ArchiveManifest;
  try {
    manifest = parseArchiveManifest(await fetchCatalogFromR2('archive'));
    source = 'r2';
  } catch {
    manifest = fallback;
  }

  let selectedId: string | null = null;
  let search = '';
  let dirty = false;
  let saving = false;
  const pendingDeletes = new Set<string>();

  const listEl = requireEl(root, '[data-list]');
  const inspectorEl = requireEl(root, '[data-inspector]');
  const countEl = root.querySelector('[data-total-count]');
  const sourceEl = root.querySelector('[data-catalog-source]');
  const searchInput = root.querySelector('[data-search-input]');
  const saveBtn = root.querySelector('[data-action="save"]');

  function markDirty(next = true) {
    dirty = next;
    if (saveBtn instanceof HTMLButtonElement) {
      saveBtn.disabled = saving || !dirty;
    }
  }

  function visibleIds(): string[] {
    const q = search.trim().toLowerCase();
    return manifest.order.filter((id) => {
      const item = manifest.items[id];
      if (!item) {
        return false;
      }
      if (!q) {
        return true;
      }
      return [item.title, item.date, item.client || '', item.id, item.alt]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }

  function renderList() {
    const ids = visibleIds();
    if (countEl) {
      countEl.textContent = String(manifest.order.length);
    }
    if (sourceEl) {
      sourceEl.textContent = source === 'r2' ? 'Catálogo R2' : 'Catálogo local';
    }

    listEl.innerHTML = ids
      .map((id) => {
        const item = manifest.items[id];
        if (!item) {
          return '';
        }
        const selected = id === selectedId ? ' is-selected' : '';
        return `<article class="board__card${selected}" data-item="${escapeHtml(id)}">
          <button type="button" class="board__card-hit" data-action="select" data-id="${escapeHtml(id)}">
            ${previewMarkup(item, 'Sem arquivo')}
            <h2 class="board__card-title" data-item-title>${escapeHtml(item.title || item.id)}</h2>
            <p class="board__card-meta">${escapeHtml(item.date || '')}</p>
          </button>
          <div class="board__card-actions">
            <button type="button" data-action="move-up" data-id="${escapeHtml(id)}" aria-label="Mover para cima">↑</button>
            <button type="button" data-action="move-down" data-id="${escapeHtml(id)}" aria-label="Mover para baixo">↓</button>
          </div>
        </article>`;
      })
      .join('');
  }

  function renderInspector() {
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
      <label class="inspector__label">Título
        <input type="text" data-field="title" value="${escapeHtml(item.title)}" />
      </label>
      <label class="inspector__label">Data
        <input type="text" data-field="date" value="${escapeHtml(item.date)}" />
      </label>
      <label class="inspector__label">Cliente
        <input type="text" data-field="client" value="${escapeHtml(item.client || '')}" />
      </label>
      <label class="inspector__label">Alt
        <input type="text" data-field="alt" value="${escapeHtml(item.alt)}" />
      </label>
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
    const key = versionedObjectKey('archive', item.id, file);
    const size = await readImageSize(file);
    await uploadMedia(file, key);
    if (item.key && item.key !== key) {
      pendingDeletes.add(item.key);
    }
    item.key = key;
    item.width = size.width;
    item.height = size.height;
    item.ext = archiveExtFromFile(file);
    if (!item.alt) {
      item.alt = item.title;
    }
    markDirty();
    renderList();
    renderInspector();
    showToast(root, 'Arquivo enviado.');
  }

  async function persistDeletes() {
    for (const key of pendingDeletes) {
      try {
        await deleteObject(key);
      } catch {
        // orphan keys are acceptable; the catalog is the source of truth
      }
    }
    pendingDeletes.clear();
  }

  root.addEventListener('click', async (event) => {
    const target = (event.target as HTMLElement).closest('[data-action]');
    if (!(target instanceof HTMLElement)) {
      return;
    }
    const action = target.dataset.action;
    const id = target.dataset.id || selectedId;

    if (action === 'select' && id) {
      select(id);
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
      if (!window.confirm(`Apagar “${item.title || item.id}”?`)) {
        return;
      }
      if (item.key && !item.key.endsWith('/pending.jpg')) {
        pendingDeletes.add(item.key);
      }
      const items = { ...manifest.items };
      delete items[selectedId];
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
      const missingFile = manifest.order.some((entry) =>
        manifest.items[entry]?.key.endsWith('/pending.jpg')
      );
      if (missingFile) {
        showToast(root, 'Envie o arquivo de cada item novo antes de salvar.');
        return;
      }
      saving = true;
      markDirty(dirty);
      try {
        parseArchiveManifest(manifest);
        const result = await putCatalog('archive', manifest);
        await persistDeletes();
        source = result.storedInR2 ? 'r2' : source;
        markDirty(false);
        renderList();
        showToast(root, result.storedInR2 ? 'Salvo no R2.' : 'Validado (R2 ausente).');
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

    const item = selectedId ? manifest.items[selectedId] : null;
    if (!item) {
      return;
    }

    const name = field.dataset.field;
    if (name === 'title') {
      item.title = field.value;
      if (!item.alt) {
        item.alt = field.value;
      }
      markDirty();
      const titleNode = listEl.querySelector(`[data-item="${item.id}"] [data-item-title]`);
      if (titleNode) {
        titleNode.textContent = item.title;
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
      item.alt = field.value;
      markDirty();
      return;
    }
  });

  root.addEventListener('change', async (event) => {
    const field = event.target;
    if (!(field instanceof HTMLInputElement) || field.dataset.field !== 'file') {
      return;
    }
    const file = field.files?.[0];
    const item = selectedId ? manifest.items[selectedId] : null;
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
  renderList();
  renderInspector();
}
