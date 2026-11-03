import {
  type MusicManifest,
  type MusicMode,
  type MusicTrack,
  parseMusicManifest,
  resolveMediaUrl,
  slugify,
} from '@gabi/catalog';
import {
  type BaseVersion,
  deleteMedia,
  putCatalog,
  reindexDatabase,
  uploadMedia,
} from '@lib/admin-api';
import { escapeHtml, moveId, showToast, uniqueId } from '@lib/board-ui';
import { documentVersion } from '@lib/document-version';
import { musicExtFromFile, readAudioDuration } from '@lib/media-keys';
import { reindexAfterSave } from './index-update';

/**
 * Board of the site-wide player (#39). Unlike the other boards, removing or
 * replacing a track deletes its bytes after the save: the player reads the
 * manifest at runtime, so nothing published still points at the old key.
 */

export const MODE_LABELS: Record<MusicMode, string> = {
  loop: 'Playlist em loop',
  shuffle: 'Aleatória',
  single: 'Uma faixa em loop',
};

function requireEl(root: HTMLElement, selector: string): HTMLElement {
  const el = root.querySelector(selector);
  if (!(el instanceof HTMLElement)) {
    throw new Error(`Missing ${selector}`);
  }
  return el;
}

function emptyManifest(): MusicManifest {
  return { version: 1, catalog: 'music', mode: 'loop', order: [], items: {} };
}

function trackUrl(track: MusicTrack): string {
  try {
    return resolveMediaUrl(track.key);
  } catch {
    return '';
  }
}

export function formatDuration(seconds?: number): string {
  if (seconds === undefined || !Number.isFinite(seconds)) {
    return '—';
  }
  const total = Math.round(seconds);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

export function titleFromFileName(name: string): string {
  const base = name
    .replace(/\.[a-z0-9]+$/i, '')
    .replace(/[-_]+/g, ' ')
    .trim();
  return base ? base.charAt(0).toUpperCase() + base.slice(1) : 'Faixa';
}

function musicObjectKey(id: string, ext: 'mp3' | 'ogg'): string {
  return `music/${slugify(id)}-${Date.now().toString(36)}.${ext}`;
}

/**
 * GET the manifest and its version (#93). 404 means no track was saved yet,
 * which is not an error.
 */
async function loadManifest(): Promise<{ manifest: MusicManifest; version: BaseVersion }> {
  const res = await fetch('/api/catalogs/music', {
    credentials: 'include',
    headers: { accept: 'application/json' },
  });
  if (res.status === 404) {
    return { manifest: emptyManifest(), version: null };
  }
  if (!res.ok) {
    throw new Error(`${res.status} ${res.statusText}`);
  }
  const raw: unknown = await res.json();
  return { manifest: parseMusicManifest(raw), version: await documentVersion(raw) };
}

export async function mountMusicBoard(root: HTMLElement): Promise<void> {
  let loadError = false;
  let manifest: MusicManifest = emptyManifest();
  /** Versão do manifesto que esta aba carregou ou salvou por último (#93). */
  let baseVersion: BaseVersion = null;
  let selectedId: string | null = null;
  let dirty = false;
  let saving = false;
  let uploading = 0;
  /** Keys removed or replaced since the last save; deleted once the save lands. */
  const pendingDeletes = new Set<string>();

  const listEl = requireEl(root, '[data-list]');
  const inspectorEl = requireEl(root, '[data-inspector]');
  const countEl = root.querySelector('[data-total-count]');
  const saveBtn = root.querySelector('[data-action="save"]');
  const modeSelect = root.querySelector('[data-field="mode"]');
  const uploadInput = root.querySelector('[data-upload-input]');

  function syncControls() {
    if (saveBtn instanceof HTMLButtonElement) {
      saveBtn.disabled = saving || uploading > 0 || !dirty || loadError;
    }
    if (modeSelect instanceof HTMLSelectElement) {
      modeSelect.value = manifest.mode;
      modeSelect.disabled = loadError;
    }
    if (uploadInput instanceof HTMLInputElement) {
      uploadInput.disabled = loadError;
    }
  }

  function markDirty(next = true) {
    dirty = next;
    syncControls();
  }

  async function reload() {
    try {
      ({ manifest, version: baseVersion } = await loadManifest());
      loadError = false;
    } catch {
      loadError = true;
      manifest = emptyManifest();
      selectedId = null;
    }
  }

  function renderList() {
    if (countEl) {
      countEl.textContent = String(loadError ? 0 : manifest.order.length);
    }
    if (loadError) {
      listEl.innerHTML = `<div class="board__error">Não foi possível carregar a música do R2. <button type="button" data-action="retry">Tentar de novo</button></div>`;
      return;
    }
    if (manifest.order.length === 0) {
      listEl.innerHTML = `<div class="board__empty" data-music-empty>Nenhuma faixa. Envie arquivos .mp3 ou .ogg — o player do site só aparece com pelo menos uma.</div>`;
      return;
    }
    listEl.innerHTML = manifest.order
      .map((id, index) => {
        const track = manifest.items[id];
        if (!track) {
          return '';
        }
        const selected = id === selectedId ? ' is-selected' : '';
        const first = manifest.mode === 'single' && index === 0 ? ' · toca sozinha' : '';
        return `<article class="board__card board__card--track${selected}" data-item="${escapeHtml(id)}">
          <button type="button" class="board__card-hit" data-action="select" data-id="${escapeHtml(id)}">
            <span class="board__card-index">${index + 1}</span>
            <h2 class="board__card-title" data-item-title>${escapeHtml(track.title)}</h2>
            <p class="board__card-meta">${escapeHtml(track.artist || 'Sem artista')} · ${formatDuration(track.duration)}${first}</p>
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
    const track = selectedId ? manifest.items[selectedId] : null;
    if (!track) {
      inspectorEl.innerHTML = `<div class="inspector__empty" data-inspector-empty>
        <p>Selecione uma faixa ou envie novas.</p>
      </div>`;
      return;
    }
    const src = trackUrl(track);
    inspectorEl.innerHTML = `<form class="inspector" data-inspector-form>
      ${src ? `<audio class="inspector__audio" controls preload="none" src="${escapeHtml(src)}"></audio>` : ''}
      <label class="inspector__label">Título
        <input type="text" data-field="title" value="${escapeHtml(track.title)}" />
      </label>
      <label class="inspector__label">Artista
        <input type="text" data-field="artist" value="${escapeHtml(track.artist || '')}" />
      </label>
      <label class="inspector__label">Crédito / licença
        <input type="text" data-field="credit" value="${escapeHtml(track.credit || '')}" />
      </label>
      <label class="inspector__label">Trocar arquivo
        <input type="file" accept="audio/mpeg,audio/ogg,.mp3,.ogg" data-field="file" />
      </label>
      <p class="inspector__hint">${formatDuration(track.duration)} · <code>${escapeHtml(track.key)}</code></p>
      <button type="button" class="board__btn board__btn--danger" data-action="delete">Apagar</button>
    </form>`;
  }

  function select(id: string | null) {
    selectedId = id;
    renderList();
    renderInspector();
  }

  async function uploadTrackFile(file: File, id: string) {
    const ext = musicExtFromFile(file);
    if (!ext) {
      throw new Error(`${file.name}: use .mp3 ou .ogg.`);
    }
    const key = musicObjectKey(id, ext);
    const duration = await readAudioDuration(file);
    await uploadMedia(file, key);
    return { key, ext, duration };
  }

  async function addFiles(files: File[]) {
    uploading += 1;
    syncControls();
    let added = 0;
    try {
      for (const file of files) {
        const taken = new Set(Object.keys(manifest.items));
        const title = titleFromFileName(file.name);
        const id = uniqueId(slugify(title), taken);
        try {
          showToast(root, `Enviando ${file.name}…`);
          const { key, ext, duration } = await uploadTrackFile(file, id);
          const track: MusicTrack = { id, key, ext, title, ...(duration ? { duration } : {}) };
          manifest = {
            ...manifest,
            order: [...manifest.order, id],
            items: { ...manifest.items, [id]: track },
          };
          added += 1;
          markDirty();
          renderList();
        } catch (err) {
          showToast(root, err instanceof Error ? err.message : `Falha ao enviar ${file.name}.`);
        }
      }
    } finally {
      uploading -= 1;
      syncControls();
    }
    if (added > 0) {
      showToast(
        root,
        added === 1
          ? 'Faixa enviada. Salve para publicar.'
          : `${added} faixas enviadas. Salve para publicar.`
      );
    }
  }

  async function replaceFile(track: MusicTrack, file: File) {
    uploading += 1;
    syncControls();
    try {
      const { key, ext, duration } = await uploadTrackFile(file, track.id);
      pendingDeletes.add(track.key);
      pendingDeletes.delete(key);
      track.key = key;
      track.ext = ext;
      if (duration) {
        track.duration = duration;
      } else {
        delete track.duration;
      }
      markDirty();
      renderList();
      renderInspector();
      showToast(root, 'Arquivo trocado. Salve para publicar.');
    } catch (err) {
      showToast(root, err instanceof Error ? err.message : 'Falha ao enviar.');
    } finally {
      uploading -= 1;
      syncControls();
    }
  }

  async function save() {
    if (saving || loadError || uploading > 0) {
      return;
    }
    saving = true;
    syncControls();
    try {
      parseMusicManifest(manifest);
      baseVersion = await putCatalog('music', manifest, baseVersion);
      // A lista já está no R2: se o índice falhar, o toast diz isso e o motivo (#204).
      await reindexAfterSave(reindexDatabase);
      markDirty(false);

      const live = new Set(Object.values(manifest.items).map((track) => track.key));
      const failed: string[] = [];
      for (const key of [...pendingDeletes]) {
        if (live.has(key)) {
          pendingDeletes.delete(key);
          continue;
        }
        try {
          await deleteMedia(key);
          pendingDeletes.delete(key);
        } catch {
          failed.push(key);
        }
      }
      renderList();
      showToast(
        root,
        failed.length
          ? `Salvo. ${failed.length} arquivo(s) antigo(s) não saíram do bucket; salve de novo para tentar.`
          : 'Salvo no R2. O site já toca a lista nova.'
      );
      if (failed.length) {
        markDirty();
      }
    } catch (err) {
      showToast(root, err instanceof Error ? err.message : 'Falha ao salvar.');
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
    const id = target.dataset.id || selectedId;

    if (action === 'retry') {
      await reload();
      markDirty(false);
      renderList();
      renderInspector();
      return;
    }
    if (action === 'select' && id) {
      select(id);
      return;
    }
    if ((action === 'move-up' || action === 'move-down') && id && !loadError) {
      const next = moveId(manifest.order, id, action === 'move-up' ? -1 : 1);
      if (next !== manifest.order) {
        manifest = { ...manifest, order: next };
        markDirty();
        renderList();
      }
      return;
    }
    if (action === 'delete' && selectedId) {
      const track = manifest.items[selectedId];
      if (
        !track ||
        !window.confirm(`Apagar “${track.title}”? O arquivo sai do bucket ao salvar.`)
      ) {
        return;
      }
      const items = { ...manifest.items };
      delete items[selectedId];
      pendingDeletes.add(track.key);
      manifest = {
        ...manifest,
        order: manifest.order.filter((entry) => entry !== selectedId),
        items,
      };
      markDirty();
      select(null);
      showToast(root, 'Faixa removida da lista. Salve para apagar do bucket.');
      return;
    }
    if (action === 'save') {
      await save();
    }
  });

  root.addEventListener('change', async (event) => {
    const field = event.target;
    if (field instanceof HTMLSelectElement && field.dataset.field === 'mode') {
      manifest = { ...manifest, mode: field.value as MusicMode };
      markDirty();
      renderList();
      return;
    }
    if (!(field instanceof HTMLInputElement) || field.type !== 'file') {
      return;
    }
    const files = [...(field.files || [])];
    field.value = '';
    if (files.length === 0) {
      return;
    }
    if (field.matches('[data-upload-input]')) {
      await addFiles(files);
      return;
    }
    const track = selectedId ? manifest.items[selectedId] : null;
    const file = files[0];
    if (track && file && field.dataset.field === 'file') {
      await replaceFile(track, file);
    }
  });

  root.addEventListener('input', (event) => {
    const field = event.target;
    if (!(field instanceof HTMLInputElement) || field.type === 'file') {
      return;
    }
    const track = selectedId ? manifest.items[selectedId] : null;
    const name = field.dataset.field;
    if (!track || (name !== 'title' && name !== 'artist' && name !== 'credit')) {
      return;
    }
    const value = field.value;
    if (name === 'title') {
      track.title = value || track.id;
    } else if (value.trim()) {
      track[name] = value;
    } else {
      delete track[name];
    }
    markDirty();
    const titleNode = listEl.querySelector(`[data-item="${track.id}"] [data-item-title]`);
    if (titleNode) {
      titleNode.textContent = track.title;
    }
  });

  await reload();
  markDirty(false);
  renderList();
  renderInspector();
}
