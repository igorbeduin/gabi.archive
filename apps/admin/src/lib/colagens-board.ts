import {
  type ColagensItem,
  type ColagensManifest,
  migrateColagensBackground,
  parseColagensManifest,
  resolveMediaImageUrl,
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
  escapeHtml,
  leftoverMediaToast,
  moveId,
  SAVED_TOAST,
  showToast,
  uniqueId,
} from '@lib/board-ui';
import { uploadColagensPiece } from '@lib/colagens-upload';
import { documentVersion } from '@lib/document-version';
import { createMediaJanitor } from '@lib/media-janitor';
import { readImageSize } from '@lib/media-keys';
import { encodeWebp } from '@lib/still-upload';
import { reindexAfterSave } from './index-update';

function requireEl(root: HTMLElement, selector: string): HTMLElement {
  const el = root.querySelector(selector);
  if (!(el instanceof HTMLElement)) {
    throw new Error(`Missing ${selector}`);
  }
  return el;
}

function emptyManifest(): ColagensManifest {
  return { version: 1, catalog: 'colagens', order: [], items: {} };
}

function previewSrc(item: ColagensItem): string {
  if (item.key.endsWith('/pending.jpg')) {
    return '';
  }
  try {
    return resolveMediaImageUrl(item.key, item.ext);
  } catch {
    return '';
  }
}

export async function mountColagensBoard(root: HTMLElement): Promise<void> {
  let loadError = false;
  let manifest: ColagensManifest = emptyManifest();
  /** Versão do manifesto que esta aba carregou ou salvou por último (#93). */
  let baseVersion: BaseVersion = null;
  const janitor = createMediaJanitor(pruneMedia);
  let selectedId: string | null = null;
  let search = '';
  let dirty = false;
  let saving = false;

  const listEl = requireEl(root, '[data-list]');
  const inspectorEl = requireEl(root, '[data-inspector]');
  const countEl = root.querySelector('[data-total-count]');
  const searchInput = root.querySelector('[data-search-input]');
  const saveBtn = root.querySelector('[data-action="save"]');
  const newBtn = root.querySelector('[data-action="new"]');

  function markDirty(next = true) {
    dirty = next;
    if (saveBtn instanceof HTMLButtonElement) {
      saveBtn.disabled = saving || !dirty || loadError;
    }
    if (newBtn instanceof HTMLButtonElement) {
      newBtn.disabled = loadError;
    }
  }

  async function loadCatalog() {
    try {
      // Manifesto antigo com `background`: o céu entra como peça e o próximo
      // save grava sem o campo (#34).
      const raw = await fetchCatalogFromR2('colagens');
      manifest = migrateColagensBackground(parseColagensManifest(raw));
      baseVersion = await documentVersion(raw);
      janitor.reset({ colagens: manifest });
      loadError = false;
    } catch {
      loadError = true;
      manifest = emptyManifest();
      selectedId = null;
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
      return [item.title, item.id].join(' ').toLowerCase().includes(q);
    });
  }

  function renderList() {
    if (countEl) {
      countEl.textContent = String(loadError ? 0 : manifest.order.length);
    }

    if (loadError) {
      listEl.innerHTML = `<div class="board__error">Não foi possível carregar o catálogo do R2. <button type="button" data-action="retry">Tentar de novo</button></div>`;
      return;
    }

    const ids = visibleIds();
    listEl.innerHTML = ids
      .map((id) => {
        const item = manifest.items[id];
        if (!item) {
          return '';
        }
        const src = previewSrc(item);
        const selected = id === selectedId ? ' is-selected' : '';
        const label = item.title || item.id;
        return `<article class="board__card${selected}" data-item="${escapeHtml(id)}">
          <button type="button" class="board__card-hit" data-action="select" data-id="${escapeHtml(id)}">
            ${src ? `<img src="${escapeHtml(src)}" alt="${escapeHtml(label)}" />` : '<div class="board__card-empty">Sem arquivo</div>'}
            <h2 class="board__card-title" data-item-title>${escapeHtml(label)}</h2>
            <p class="board__card-meta">${item.width}×${item.height}</p>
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

    const src = previewSrc(item);
    inspectorEl.innerHTML = `<form class="inspector" data-inspector-form>
      <div class="inspector__preview">
        ${src ? `<img src="${escapeHtml(src)}" alt="${escapeHtml(item.title || item.id)}" />` : '<div class="board__card-empty">Envie o arquivo</div>'}
      </div>
      <label class="inspector__label">Arquivo
        <input type="file" accept="image/jpeg,image/png,image/webp,image/avif" data-field="file" />
      </label>
      <label class="inspector__label">Título
        <input type="text" data-field="title" value="${escapeHtml(item.title)}" />
      </label>
      <label class="inspector__label">Z
        <input type="number" data-field="z" value="${escapeHtml(String(item.z))}" />
      </label>
      <label class="inspector__label">Rotação
        <input type="number" data-field="rotation" step="0.1" value="${escapeHtml(String(item.rotation))}" />
      </label>
      <label class="inspector__label">Escala
        <input type="number" data-field="scale" step="0.01" min="0.01" value="${escapeHtml(String(item.scale))}" />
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

  async function replaceFile(item: ColagensItem, file: File) {
    const size = await readImageSize(file);
    // Com WebP, como o Acervo (#196): chave sem extensão e os `formats` que subiram.
    const { key, ext, formats } = await uploadColagensPiece(file, item.id, {
      upload: uploadMedia,
      encode: encodeWebp,
    });
    janitor.track(`${key}.${ext}`);
    item.key = key;
    item.width = size.width;
    item.height = size.height;
    item.ext = ext;
    item.formats = formats;
    if (!item.title) {
      item.title = item.id;
    }
    markDirty();
    renderList();
    renderInspector();
    showToast(root, 'Arquivo enviado.');
  }

  root.addEventListener('click', async (event) => {
    const target = (event.target as HTMLElement).closest('[data-action]');
    if (!(target instanceof HTMLElement)) {
      return;
    }
    const action = target.dataset.action;
    const id = target.dataset.id || selectedId;

    if (action === 'retry') {
      await loadCatalog();
      markDirty(false);
      renderList();
      renderInspector();
      return;
    }

    if (action === 'select' && id) {
      select(id);
      return;
    }

    if (action === 'move-up' || action === 'move-down') {
      if (!id || loadError) {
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
      if (loadError) {
        return;
      }
      const taken = new Set(Object.keys(manifest.items));
      const id = uniqueId(`piece-${Date.now().toString(36)}`, taken);
      const item: ColagensItem = {
        id,
        key: 'colagens/pending.jpg',
        title: 'Nova peça',
        width: 1,
        height: 1,
        ext: 'jpg',
        z: 0,
        rotation: 0,
        scale: 1,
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
      if (saving || loadError) {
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
        parseColagensManifest(manifest);
        baseVersion = await putCatalog('colagens', manifest, baseVersion);
        // A lista já está no R2: se o índice falhar, o toast diz isso e o motivo (#204).
        await reindexAfterSave(reindexDatabase);
        // Só depois do documento novo gravado: o que saiu dele sai do bucket.
        const leftover = await janitor.afterSave({ colagens: manifest });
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

    const item = selectedId ? manifest.items[selectedId] : null;
    if (!item) {
      return;
    }

    const name = field.dataset.field;
    if (name === 'title') {
      item.title = field.value;
      markDirty();
      const titleNode = listEl.querySelector(`[data-item="${item.id}"] [data-item-title]`);
      if (titleNode) {
        titleNode.textContent = item.title || item.id;
      }
      return;
    }
    if (name === 'z' || name === 'rotation' || name === 'scale') {
      const value = Number.parseFloat(field.value);
      if (!Number.isFinite(value)) {
        return;
      }
      if (name === 'scale' && value <= 0) {
        return;
      }
      item[name] = value;
      markDirty();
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

  await loadCatalog();
  markDirty(false);
  renderList();
  renderInspector();
}
