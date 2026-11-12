import {
  crossDirectorySlugConflicts,
  DB_DOCUMENT,
  type DirectoryItem,
  type DirectoryManifest,
  directorySlugs,
  parseDirectoryManifest,
  parseShowcaseCase,
  resolveMediaImageUrl,
  type ShowcaseCase,
  type ShowcaseMediaItem,
  setLocalized,
  slugify,
} from '@gabi/catalog';
import { httpDbReader } from '@gabi/catalog/fetch';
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
} from '@lib/admin-api';
import {
  bulkDeleteLabel,
  clearSelection,
  EN_FALLBACK_HINT,
  escapeHtml,
  leftoverMediaToast,
  moveId,
  moveItem,
  SAVED_TOAST,
  selectVisible,
  showToast,
  storedText,
  toggleInSet,
  uniqueId,
} from '@lib/board-ui';
import {
  type InvalidCase,
  invalidCaseReason,
  invalidCasesNotice,
  isCleanSave,
  partialSaveMessage,
  writeDirectoryCases,
} from '@lib/directory-save';
import { documentVersion, STALE_DOCUMENT_ERROR } from '@lib/document-version';
import { createMediaJanitor } from '@lib/media-janitor';
import {
  extFromFile,
  mediaTypeFromFile,
  readImageSize,
  versionedObjectKey,
  versionedObjectStem,
} from '@lib/media-keys';
import { editTextBlock, isTextBlockField, showcaseItemRows } from '@lib/showcase-items';
import { encodeWebp, uploadStill } from '@lib/still-upload';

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
  // Branding e Trabalhos dividem `showcase/<slug>.json`: um slug não pode
  // existir nas duas listagens (#61).
  const otherCategory = category === 'branding' ? 'trabalhos' : 'branding';
  const otherLabel = otherCategory === 'branding' ? 'Branding' : 'Trabalhos';
  let otherSlugs = new Set<string>();

  let manifest: DirectoryManifest | null = null;
  // Loaded from R2 with the manifest (no build-time copy): a case missing here
  // would be saved back as an empty one.
  let cases: Record<string, ShowcaseCase> = {};
  /**
   * Versões que esta aba carregou ou salvou por último (#93): o manifesto e
   * cada case, pelo slug no R2. Slug sem entrada = case que não existia.
   */
  let manifestVersion: BaseVersion = null;
  let caseVersions = new Map<string, BaseVersion>();
  let selectedId: string | null = null;
  let search = '';
  let dirty = false;
  let saving = false;
  const pendingCaseDeletes = new Set<string>();
  const janitor = createMediaJanitor(pruneMedia);

  function mediaState(current: DirectoryManifest) {
    return { directories: { [category]: current }, cases: Object.values(cases) };
  }
  const bulkSelected = new Set<string>();

  const listEl = requireEl(root, '[data-list]');
  const inspectorEl = requireEl(root, '[data-inspector]');
  const countEl = root.querySelector('[data-total-count]');
  const r2StatusEl = root.querySelector('[data-r2-status]');
  const saveBtn = root.querySelector('[data-action="save"]');
  const loadNoticeEl = root.querySelector('[data-load-notice]');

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
        const src = hoverSrc(item);
        const selected = id === selectedId ? ' is-selected' : '';
        const bulkClass = bulkSelected.has(id) ? ' is-bulk-selected' : '';
        const title = item.title || item.slug;
        return `<article class="board__card board__card--hover${selected}${bulkClass}" data-item="${escapeHtml(id)}">
          <input type="checkbox" class="board__card-check" data-action="bulk-toggle" data-id="${escapeHtml(id)}" aria-label="Selecionar ${escapeHtml(title)}"${bulkSelected.has(id) ? ' checked' : ''} />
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
        <p>Selecione um projeto ou crie um novo.</p>
      </div>`;
      return;
    }

    const src = hoverSrc(item);
    const showcase = caseFor(item);
    const publicUrl = publicHref(`/showcase/${item.slug}`);
    const mediaRows = showcaseItemRows(showcase.media);

    inspectorEl.innerHTML = `<form class="inspector" data-inspector-form>
      <div class="inspector__preview">
        ${
          src && !item.hover.key.endsWith('/pending.jpg')
            ? `<img src="${escapeHtml(src)}" alt="${escapeHtml(item.hover.alt || item.title)}" />`
            : '<div class="board__card-empty">Envie o fundo de hover</div>'
        }
      </div>
      <label class="inspector__label">Fundo de hover
        <input type="file" accept="image/jpeg,image/png,image/webp,image/avif,image/gif,video/mp4,video/webm" data-field="hover-file" />
      </label>
      <div class="inspector__locales">
        <label class="inspector__label"><span>Título <span class="inspector__locale">PT</span></span>
          <input type="text" data-field="title" value="${escapeHtml(item.title)}" />
        </label>
        <label class="inspector__label"><span>Título <span class="inspector__locale">EN</span></span>
          <input type="text" data-field="title-en" value="${escapeHtml(storedText(showcase.title, 'en'))}" placeholder="${EN_FALLBACK_HINT}" />
        </label>
      </div>
      <p class="inspector__hint">O EN vale para a página do projeto; a listagem usa o título PT.</p>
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
          <input type="file" accept="image/jpeg,image/png,image/webp,image/avif,image/gif,video/mp4,video/webm" data-action="add-media" />
        </label>
        <button type="button" class="board__btn" data-action="add-text">Adicionar texto</button>
        <p class="inspector__hint">Blocos de texto aparecem na página do projeto na posição da lista (linha em branco separa parágrafos).</p>
      </section>
      <button type="button" class="board__btn board__btn--danger" data-action="delete">Apagar</button>
    </form>`;
  }

  async function select(id: string | null) {
    selectedId = id;
    renderList();
    renderInspector();
    const item = id && manifest ? manifest.items[id] : null;
    if (!item || item.hover.key.endsWith('/pending.jpg')) {
      return;
    }
    const remote = await fetchShowcaseFromR2(item.slug);
    if (remote && !dirty && selectedId === id) {
      cases[item.slug] = remote.showcase;
      caseVersions.set(item.slug, remote.version);
      renderInspector();
    }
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
    const media: ShowcaseMediaItem = {
      type,
      src,
      alt: item.title,
      fullWidth: true,
      width: size.width,
      height: size.height,
      ...(formats ? { formats } : {}),
    };
    showcase.media = [...showcase.media, media];
    markDirty();
    renderInspector();
    showToast(root, 'Anexo enviado.');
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

  /** Slug já usado por outro projeto desta board ou da outra listagem. */
  function slugTakenBy(slug: string, itemId: string): string | null {
    if (otherSlugs.has(slug)) {
      return otherLabel;
    }
    const sameBoard = Object.values(manifest?.items ?? {}).some(
      (entry) => entry.id !== itemId && entry.slug === slug
    );
    return sameBoard ? 'outro projeto desta lista' : null;
  }

  async function loadFromR2() {
    try {
      const raw = await fetchCatalogFromR2(catalogName);
      const loaded = parseDirectoryManifest(raw);
      const loadedVersion = await documentVersion(raw);
      // Sem a outra listagem a board ainda abre; o save confere de novo.
      otherSlugs = directorySlugs(await fetchOtherListing().catch(() => null));
      const stored = await loadCases(loaded);
      cases = stored.cases;
      caseVersions = stored.versions;
      manifest = loaded;
      manifestVersion = loadedVersion;
      janitor.reset(mediaState(loaded));
      setR2Status(true);
      // Com case inválido, a board já abre suja: salvar é o conserto (#215).
      markDirty(stored.invalid.length > 0);
      renderLoadNotice(stored.invalid);
      renderList();
      renderInspector();
    } catch {
      manifest = null;
      selectedId = null;
      setR2Status(false);
      renderLoadNotice([]);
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
      void select(id);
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
      const titles = ids.map((entry) => current.items[entry]?.title || entry);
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
        delete cases[item.slug];
        pendingCaseDeletes.add(item.slug);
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
        void select(null);
      } else {
        renderList();
        renderInspector();
      }
      showToast(root, 'Projetos removidos da lista. Salve para persistir.');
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
      const taken = new Set([...Object.keys(manifest.items), ...otherSlugs]);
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

    if (action === 'add-text' || action === 'move-media-up' || action === 'move-media-down') {
      const item = selectedId ? manifest.items[selectedId] : null;
      if (!item) {
        return;
      }
      const showcase = caseFor(item);
      if (action === 'add-text') {
        showcase.media = [...showcase.media, { type: 'text', text: '' }];
      } else {
        const index = Number(target.dataset.index);
        const next = moveItem(showcase.media, index, action === 'move-media-up' ? -1 : 1);
        if (next === showcase.media) {
          return;
        }
        showcase.media = next;
      }
      markDirty();
      renderInspector();
      return;
    }

    if (action === 'remove-media') {
      const item = selectedId ? manifest.items[selectedId] : null;
      if (!item) {
        return;
      }
      const index = Number(target.dataset.index);
      const showcase = caseFor(item);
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
      const items = { ...manifest.items };
      delete items[selectedId];
      bulkSelected.delete(selectedId);
      manifest = {
        ...manifest,
        order: manifest.order.filter((entry) => entry !== selectedId),
        items,
      };
      delete cases[item.slug];
      pendingCaseDeletes.add(item.slug);
      markDirty();
      void select(null);
      showToast(root, 'Projeto removido da lista. Salve para persistir.');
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
      const missingHover = current.order.some((entry) =>
        current.items[entry]?.hover.key.endsWith('/pending.jpg')
      );
      if (missingHover) {
        showToast(root, 'Envie o fundo de hover de cada projeto novo antes de salvar.');
        return;
      }
      // Regravar um case inválido apaga o texto dele: só com o ok de quem salva (#215).
      const listedSlugs = new Set(current.order.map((entry) => current.items[entry]?.slug));
      const overwritten = invalidCases.filter(({ slug }) => listedSlugs.has(slug));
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
      markDirty(dirty);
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
        // Outra aba pode ter salvo (e apagado mídias) depois que esta carregou:
        // nada é gravado se o manifesto ou algum case mudou no R2 (#93).
        const bases: Record<string, BaseVersion> = {
          [DB_DOCUMENT.catalog(catalogName)]: manifestVersion,
        };
        // Slug que a board não carregou (renomeado, projeto novo): vale o que
        // o R2 tem agora, como antes do #93; um case deixado lá por um rename
        // antigo não pode travar o save para sempre.
        const read = httpDbReader(undefined, freshDbFetch);
        for (const slug of showcases.keys()) {
          if (!caseVersions.has(slug)) {
            const data = await read(DB_DOCUMENT.showcase(slug));
            caseVersions.set(slug, data == null ? null : await documentVersion(data));
          }
          bases[DB_DOCUMENT.showcase(slug)] = caseVersions.get(slug) ?? null;
        }
        await assertUnchanged(bases);
        manifestVersion = await putCatalog(catalogName, current, manifestVersion);
        // Um conflito antigo no R2 não pode apagar o case que a outra listagem usa.
        const queued = [...pendingCaseDeletes];
        const deletes = queued.filter((slug) => !(slug in cases) && !otherSlugs.has(slug));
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
              await deleteShowcase(slug);
              caseVersions.set(slug, null);
            },
            reindexDatabase,
          },
          showcases,
          deletes
        );
        // Sai da fila o que saiu do bucket e o que não deve ser apagado (voltou
        // à lista ou é da outra listagem); fica só o delete que falhou.
        for (const slug of queued) {
          if (!result.failedDeletes.includes(slug)) {
            pendingCaseDeletes.delete(slug);
          }
        }
        // Case inválido já regravado (ou removido) sai do aviso, mesmo com o
        // índice ainda falhando por outro documento.
        renderLoadNotice(
          invalidCases.filter(
            ({ slug }) => result.failedPuts.includes(slug) || result.failedDeletes.includes(slug)
          )
        );
        if (!isCleanSave(result)) {
          // A board continua suja: salvar de novo regrava tudo.
          renderList();
          showToast(
            root,
            staleCase
              ? // O conflito não esconde a falha do índice (#204).
                `Lista salva, mas ${STALE_DOCUMENT_ERROR}${
                  result.reindexError === null
                    ? ''
                    : ` E o índice (db.json) não foi atualizado: ${result.reindexError}.`
                }`
              : partialSaveMessage(result),
            10000
          );
          return;
        }
        // Só depois dos documentos novos gravados: o que saiu deles sai do bucket.
        const leftover = await janitor.afterSave(mediaState(current));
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
    if (field instanceof HTMLTextAreaElement) {
      editTextBlockField(field);
      return;
    }
    if (!(field instanceof HTMLInputElement)) {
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
      if (item.hover.key.endsWith('/pending.jpg')) {
        const taken = new Set(
          Object.values(manifest.items)
            .filter((entry) => entry.id !== item.id)
            .flatMap((entry) => [entry.id, entry.slug])
            .concat([...otherSlugs])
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

    if (field.dataset.field === 'title-en') {
      const showcase = caseFor(item);
      showcase.title = setLocalized(showcase.title, 'en', field.value);
      markDirty();
      return;
    }

    if (field.dataset.field === 'slug') {
      const previous = item.slug;
      const nextSlug = slugify(field.value);
      const takenBy = nextSlug && nextSlug !== previous ? slugTakenBy(nextSlug, item.id) : null;
      if (takenBy) {
        // Mantém o último slug válido: o case não pode sobrescrever o de outro
        // projeto. O campo volta para ele ao sair (listener de `change`).
        if (!field.hasAttribute('aria-invalid')) {
          showToast(root, `O slug "${nextSlug}" já é usado em ${takenBy}.`);
        }
        field.setAttribute('aria-invalid', 'true');
        return;
      }
      field.removeAttribute('aria-invalid');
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

    if (field.dataset.field === 'media-alt' || field.dataset.field === 'media-alt-en') {
      const index = Number(field.dataset.index);
      const media = caseFor(item).media[index];
      if (media && media.type !== 'text') {
        const locale = field.dataset.field === 'media-alt' ? 'pt' : 'en';
        media.alt = setLocalized(media.alt, locale, field.value);
        markDirty();
      }
      return;
    }

    editTextBlockField(field);
  });

  /** Título e texto de um bloco de texto do case (#348), em PT ou EN. */
  function editTextBlockField(field: HTMLInputElement | HTMLTextAreaElement) {
    const kind = field.dataset.field;
    const item = selectedId && manifest ? manifest.items[selectedId] : null;
    const block = item ? caseFor(item).media[Number(field.dataset.index)] : undefined;
    if (!isTextBlockField(kind) || block?.type !== 'text') {
      return;
    }
    editTextBlock(block, kind, field.value);
    markDirty();
  }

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

    if (field.dataset.field === 'slug') {
      // Slug recusado: o campo mostra o que vai ser salvo de fato.
      const item = selectedId && manifest ? manifest.items[selectedId] : null;
      if (item && field.hasAttribute('aria-invalid')) {
        field.value = item.slug;
        field.removeAttribute('aria-invalid');
      }
      return;
    }

    if (!field.files?.[0]) {
      return;
    }
    const item = selectedId && manifest ? manifest.items[selectedId] : null;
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
  await loadFromR2();
}
