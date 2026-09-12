import {
  type DirectoryItem,
  type DirectoryManifest,
  parseDirectoryManifest,
  parseShowcaseCase,
  resolveMediaImageUrl,
  type ShowcaseCase,
  type ShowcaseMediaItem,
} from '@gabi/catalog';
import {
  type CatalogName,
  deleteObject,
  fetchCatalogFromR2,
  fetchShowcaseFromR2,
  putCatalog,
  putShowcase,
  uploadMedia,
} from '@lib/admin-api';
import { escapeHtml, moveId, showToast, uniqueId } from '@lib/board-ui';
import { mediaTypeFromFile, readImageSize, slugify, versionedObjectKey } from '@lib/media-keys';

function requireEl(root: HTMLElement, selector: string): HTMLElement {
  const el = root.querySelector(selector);
  if (!(el instanceof HTMLElement)) {
    throw new Error(`Missing ${selector}`);
  }
  return el;
}

function hoverSrc(item: DirectoryItem): string {
  try {
    return resolveMediaImageUrl(item.hover.key);
  } catch {
    return '';
  }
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

function emptyCase(item: DirectoryItem): ShowcaseCase {
  return {
    title: item.title || item.slug,
    slug: item.slug,
    category: item.category,
    description: '',
    media: [],
    videoPreview: item.hover.key.endsWith('/pending.jpg') ? undefined : item.hover.key,
  };
}

export async function mountDirectoryBoard(root: HTMLElement): Promise<void> {
  const category = (root.dataset.category === 'trabalhos' ? 'trabalhos' : 'branding') as
    | 'branding'
    | 'trabalhos';
  const catalogName = category as CatalogName;

  const ssgNode = root.querySelector('[data-ssg-manifest]');
  const casesNode = root.querySelector('[data-ssg-cases]');
  const fallback = parseDirectoryManifest(JSON.parse(ssgNode?.textContent || '{}'));
  const embeddedCases = (JSON.parse(casesNode?.textContent || '{}') || {}) as Record<
    string,
    ShowcaseCase
  >;

  let source: 'r2' | 'ssg' = 'ssg';
  let manifest: DirectoryManifest;
  try {
    manifest = parseDirectoryManifest(await fetchCatalogFromR2(catalogName));
    source = 'r2';
  } catch {
    manifest = fallback;
  }

  const cases: Record<string, ShowcaseCase> = { ...embeddedCases };
  let selectedId: string | null = null;
  let search = '';
  let dirty = false;
  let saving = false;
  const pendingDeletes = new Set<string>();

  const listEl = requireEl(root, '[data-list]');
  const inspectorEl = requireEl(root, '[data-inspector]');
  const countEl = root.querySelector('[data-total-count]');
  const sourceEl = root.querySelector('[data-catalog-source]');
  const saveBtn = root.querySelector('[data-action="save"]');

  function publicHref(path: string): string {
    const origin = (document.body.dataset.publicOrigin || '').replace(/\/+$/, '');
    return origin ? `${origin}${path}` : path;
  }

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
      return [item.title, item.slug, item.id].join(' ').toLowerCase().includes(q);
    });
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
        const src = hoverSrc(item);
        const selected = id === selectedId ? ' is-selected' : '';
        return `<article class="board__card board__card--hover${selected}" data-item="${escapeHtml(id)}">
          <button type="button" class="board__card-hit" data-action="select" data-id="${escapeHtml(id)}">
            ${
              src && !item.hover.key.endsWith('/pending.jpg')
                ? `<img src="${escapeHtml(src)}" alt="${escapeHtml(item.hover.alt || item.title)}" />`
                : '<div class="board__card-empty">Sem hover</div>'
            }
            <h2 class="board__card-title" data-item-title>${escapeHtml(item.title || item.slug)}</h2>
            <p class="board__card-meta">${escapeHtml(item.slug)}</p>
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
        <p>Selecione um projeto ou crie um novo.</p>
      </div>`;
      return;
    }

    const src = hoverSrc(item);
    const showcase = caseFor(item);
    const publicUrl = publicHref(`/showcase/${item.slug}`);
    const mediaRows = showcase.media
      .map((media, index) => {
        let thumb = '';
        try {
          thumb = resolveMediaImageUrl(media.src);
        } catch {
          thumb = media.src;
        }
        return `<li class="inspector__media" data-media-index="${index}">
          ${
            media.type === 'video'
              ? `<span class="inspector__media-kind">vídeo</span>`
              : `<img src="${escapeHtml(thumb)}" alt="${escapeHtml(media.alt)}" />`
          }
          <input type="text" data-field="media-alt" data-index="${index}" value="${escapeHtml(media.alt)}" aria-label="Alt da mídia" />
          <button type="button" data-action="remove-media" data-index="${index}">Remover</button>
        </li>`;
      })
      .join('');

    inspectorEl.innerHTML = `<form class="inspector" data-inspector-form>
      <div class="inspector__preview">
        ${
          src && !item.hover.key.endsWith('/pending.jpg')
            ? `<img src="${escapeHtml(src)}" alt="${escapeHtml(item.hover.alt || item.title)}" />`
            : '<div class="board__card-empty">Envie o fundo de hover</div>'
        }
      </div>
      <label class="inspector__label">Fundo de hover
        <input type="file" accept="image/*,video/mp4,video/webm" data-field="hover-file" />
      </label>
      <label class="inspector__label">Título
        <input type="text" data-field="title" value="${escapeHtml(item.title)}" />
      </label>
      <label class="inspector__label">Slug
        <input type="text" data-field="slug" value="${escapeHtml(item.slug)}" />
      </label>
      <p class="inspector__hint">id: <code>${escapeHtml(item.id)}</code></p>
      <a class="inspector__link" href="${escapeHtml(publicUrl)}" data-public-link>Ver no site</a>
      <section class="inspector__extras" data-showcase-extras>
        <h3>Assets da página</h3>
        <p>Opcionais. O hover da listagem é o visual principal.</p>
        <ul data-media-list>${mediaRows || '<li class="inspector__hint">Nenhum anexo ainda.</li>'}</ul>
        <label class="inspector__label">Adicionar arquivo
          <input type="file" accept="image/*,video/mp4,video/webm" data-action="add-media" />
        </label>
      </section>
      <button type="button" class="board__btn board__btn--danger" data-action="delete">Apagar</button>
    </form>`;
  }

  async function select(id: string | null) {
    selectedId = id;
    renderList();
    renderInspector();
    const item = id ? manifest.items[id] : null;
    if (!item || item.hover.key.endsWith('/pending.jpg')) {
      return;
    }
    const remote = await fetchShowcaseFromR2(item.slug);
    if (remote && !dirty && selectedId === id) {
      cases[item.slug] = remote;
      renderInspector();
    }
  }

  async function replaceHover(item: DirectoryItem, file: File) {
    const key = versionedObjectKey('hover', item.slug, file);
    const size = await readImageSize(file);
    await uploadMedia(file, key);
    if (item.hover.key && item.hover.key !== key && !item.hover.key.endsWith('/pending.jpg')) {
      pendingDeletes.add(item.hover.key);
    }
    item.hover = {
      key,
      width: size.width,
      height: size.height,
      alt: item.hover.alt || item.title,
    };
    const showcase = caseFor(item);
    showcase.videoPreview = key;
    markDirty();
    renderList();
    renderInspector();
    showToast(root, 'Hover enviado.');
  }

  async function addMedia(item: DirectoryItem, file: File) {
    const key = versionedObjectKey('showcase', item.slug, file);
    const size = await readImageSize(file);
    await uploadMedia(file, key);
    const showcase = caseFor(item);
    const media: ShowcaseMediaItem = {
      type: mediaTypeFromFile(file),
      src: key,
      alt: item.title,
      fullWidth: true,
      width: size.width,
      height: size.height,
    };
    showcase.media = [...showcase.media, media];
    markDirty();
    renderInspector();
    showToast(root, 'Anexo enviado.');
  }

  async function persistDeletes() {
    for (const key of pendingDeletes) {
      try {
        await deleteObject(key);
      } catch {
        // catalog is the source of truth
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
      void select(id);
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
      const id = uniqueId(`projeto-${Date.now().toString(36)}`, taken);
      const item: DirectoryItem = {
        id,
        slug: id,
        title: 'Novo projeto',
        category,
        hover: { key: 'hover/pending.jpg' },
      };
      manifest = {
        ...manifest,
        order: [id, ...manifest.order],
        items: { ...manifest.items, [id]: item },
      };
      cases[item.slug] = emptyCase(item);
      markDirty();
      void select(id);
      showToast(root, 'Envie o fundo de hover e ajuste o título.');
      return;
    }

    if (action === 'remove-media') {
      const item = selectedId ? manifest.items[selectedId] : null;
      if (!item) {
        return;
      }
      const index = Number(target.dataset.index);
      const showcase = caseFor(item);
      const removed = showcase.media[index];
      if (removed?.src && !removed.src.startsWith('http') && !removed.src.startsWith('/')) {
        pendingDeletes.add(removed.src);
      }
      showcase.media = showcase.media.filter((_, i) => i !== index);
      markDirty();
      renderInspector();
      return;
    }

    if (action === 'delete' && selectedId) {
      const item = manifest.items[selectedId];
      if (!item) {
        return;
      }
      if (!window.confirm(`Apagar “${item.title || item.slug}”?`)) {
        return;
      }
      if (item.hover.key && !item.hover.key.endsWith('/pending.jpg')) {
        pendingDeletes.add(item.hover.key);
      }
      const showcase = cases[item.slug];
      for (const media of showcase?.media || []) {
        if (media.src && !media.src.startsWith('http') && !media.src.startsWith('/')) {
          pendingDeletes.add(media.src);
        }
      }
      const items = { ...manifest.items };
      delete items[selectedId];
      manifest = {
        ...manifest,
        order: manifest.order.filter((entry) => entry !== selectedId),
        items,
      };
      delete cases[item.slug];
      markDirty();
      void select(null);
      showToast(root, 'Projeto removido da lista. Salve para persistir.');
      return;
    }

    if (action === 'save') {
      if (saving) {
        return;
      }
      const missingHover = manifest.order.some((entry) =>
        manifest.items[entry]?.hover.key.endsWith('/pending.jpg')
      );
      if (missingHover) {
        showToast(root, 'Envie o fundo de hover de cada projeto novo antes de salvar.');
        return;
      }
      saving = true;
      markDirty(dirty);
      try {
        parseDirectoryManifest(manifest);
        const result = await putCatalog(catalogName, manifest);
        for (const id of manifest.order) {
          const item = manifest.items[id];
          if (!item) {
            continue;
          }
          const showcase = parseShowcaseCase({
            ...caseFor(item),
            title: item.title || item.slug,
            slug: item.slug,
            category: item.category,
            videoPreview: item.hover.key,
          });
          cases[item.slug] = showcase;
          await putShowcase(item.slug, showcase);
        }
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

    if (field.dataset.field === 'title') {
      item.title = field.value;
      const showcase = caseFor(item);
      showcase.title = field.value || item.slug;
      if (item.hover.key.endsWith('/pending.jpg')) {
        const taken = new Set(
          Object.values(manifest.items)
            .filter((entry) => entry.id !== item.id)
            .flatMap((entry) => [entry.id, entry.slug])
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
          const slugInput = inspectorEl.querySelector('[data-field="slug"]');
          if (slugInput instanceof HTMLInputElement) {
            slugInput.value = item.slug;
          }
        }
      }
      markDirty();
      const titleNode = listEl.querySelector(`[data-item="${item.id}"] [data-item-title]`);
      if (titleNode) {
        titleNode.textContent = item.title;
      }
      return;
    }

    if (field.dataset.field === 'slug') {
      const previous = item.slug;
      const nextSlug = slugify(field.value);
      if (nextSlug !== previous) {
        const moved = cases[previous];
        if (moved) {
          delete cases[previous];
          moved.slug = nextSlug;
          cases[nextSlug] = moved;
        }
      }
      item.slug = nextSlug || item.slug;
      markDirty();
      return;
    }

    if (field.dataset.field === 'media-alt') {
      const index = Number(field.dataset.index);
      const showcase = caseFor(item);
      if (showcase.media[index]) {
        showcase.media[index].alt = field.value;
        markDirty();
      }
    }
  });

  root.addEventListener('change', async (event) => {
    const field = event.target;
    if (!(field instanceof HTMLInputElement) || !field.files?.[0]) {
      return;
    }
    const item = selectedId ? manifest.items[selectedId] : null;
    if (!item) {
      return;
    }
    const file = field.files[0];

    try {
      if (field.dataset.field === 'hover-file') {
        await replaceHover(item, file);
        return;
      }
      if (field.dataset.action === 'add-media') {
        await addMedia(item, file);
      }
    } catch (err) {
      showToast(root, err instanceof Error ? err.message : 'Falha no upload.');
    }
  });

  bindBrokenImageFallback(listEl);
  bindBrokenImageFallback(inspectorEl);

  markDirty(false);
  renderList();
  renderInspector();
}
