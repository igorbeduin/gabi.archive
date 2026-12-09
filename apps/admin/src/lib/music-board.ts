import {
  type MusicManifest,
  type MusicMode,
  type MusicTrack,
  parseMusicManifest,
  resolveMediaUrl,
  slugify,
} from '@gabi/catalog';
// Imports relativos, como o `colagens-board.ts`: o teste unitário importa o markup daqui.
import { type BaseVersion, deleteMedia, putCatalog, uploadMedia } from './admin-api';
import {
  bindAdminDialog,
  DIALOG_STEP_BUTTONS,
  dialogHeadMarkup,
  dialogNavMarkup,
  dialogOrderMarkup,
} from './admin-dialog';
import { escapeHtml, showToast, type ToastState, uniqueId } from './board-ui';
import {
  countListChanges,
  type DataTableColumn,
  dataTableMarkup,
  pieceCellMarkup,
  positionLabel,
} from './data-table';
import { documentVersion } from './document-version';
import { musicExtFromFile, readAudioDuration } from './media-keys';
import {
  focusRow,
  lockFileInputs,
  moveInDialog,
  type RetryPending,
  refocusFileField,
  refreshRow,
  requireEl,
  rowAfterRemoval,
  saveAndPrune,
  setR2Status,
  stepInDialog,
  syncSaveControls,
  withUploadIndicator,
} from './table-board';

/**
 * Quadro da Música (#39, #413): tabela na largura toda e edição da faixa num modal, no padrão do
 * Acervo (#379). Diferente dos outros quadros, tirar ou trocar uma faixa apaga os bytes dela
 * depois do save: o player lê o manifesto em runtime, então nada publicado aponta mais para a
 * chave antiga. O markup é puro (sem DOM), para o teste unitário; o modal só edita o estado
 * local, e o Salvar do cabeçalho grava no R2.
 */

export const MODE_LABELS: Record<MusicMode, string> = {
  loop: 'Playlist em loop',
  shuffle: 'Aleatória',
  single: 'Uma faixa em loop',
};

export const MUSIC_COLUMNS: readonly DataTableColumn[] = [
  { label: 'Nº', className: 'data-table__num' },
  { label: 'Faixa' },
  { label: 'Duração', className: 'data-table__num' },
  { label: 'Crédito' },
];

/** Id do título do modal (o `labelledby` do `AdminDialog` no `MusicBoard.astro`). */
export const MUSIC_DIALOG_TITLE_ID = 'music-dialog-title';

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

/** Alterações da lista (#379) e mais uma se o modo de reprodução mudou. */
export function musicChangeCount(base: MusicManifest, current: MusicManifest): number {
  return countListChanges(base, current) + (base.mode === current.mode ? 0 : 1);
}

/** Linha da tabela: Nº, Faixa (título e artista), Duração (m:ss) e Crédito. */
export function musicRowMarkup(
  track: MusicTrack,
  position: number,
  selected: boolean,
  playsAlone = false
): string {
  const meta = (track.artist || 'Sem artista') + (playsAlone ? ' · toca sozinha' : '');
  return [
    `<tr class="data-table__row${selected ? ' is-selected' : ''}" data-item="${escapeHtml(track.id)}">`,
    `<td class="data-table__num">${position}</td>`,
    pieceCellMarkup(track.id, track.title, '', undefined, meta),
    `<td class="data-table__num">${formatDuration(track.duration)}</td>`,
    `<td${track.credit ? '' : ' class="data-table__none"'}>${escapeHtml(track.credit || 'Sem crédito')}</td>`,
    '</tr>',
  ].join('');
}

/** Modal da faixa: posição, ↑ ↓ e Tirar faixa; o player, os campos, a duração e o arquivo. */
export function musicDialogMarkup(track: MusicTrack, order: readonly string[]): string {
  const src = trackUrl(track);
  // Campo e rótulo entram crus no markup: só as constantes (#458).
  const input = (
    field: 'title' | 'artist' | 'credit',
    label: 'Título' | 'Artista' | 'Crédito / licença',
    value = ''
  ) =>
    `<label class="edit-form__label">${label}<input type="text" data-field="${field}" value="${escapeHtml(value)}" /></label>`;
  return [
    '<form class="dialog-form" data-dialog-form>',
    dialogHeadMarkup(MUSIC_DIALOG_TITLE_ID, track.title),
    dialogOrderMarkup(positionLabel(order, track.id), 'Tirar faixa'),
    src
      ? `<audio class="dialog-form__audio" controls preload="none" src="${escapeHtml(src)}"></audio>`
      : '',
    input('title', 'Título', track.title),
    input('artist', 'Artista', track.artist),
    input('credit', 'Crédito / licença', track.credit),
    `<p class="edit-form__hint">Duração ${formatDuration(track.duration)} · <code>${escapeHtml(track.key)}</code></p>`,
    '<label class="edit-form__label">Trocar arquivo',
    '<input type="file" accept="audio/mpeg,audio/ogg,.mp3,.ogg" data-field="file" /></label>',
    dialogNavMarkup(DIALOG_STEP_BUTTONS),
    '</form>',
  ].join('');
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

type Action = () => void | Promise<void>;

/** Chaves do bucket que as faixas de `m` usam. */
function trackKeys(m: MusicManifest): Set<string> {
  return new Set(Object.values(m.items).map((track) => track.key));
}

export async function mountMusicBoard(root: HTMLElement): Promise<void> {
  let manifest: MusicManifest | null = null;
  /** O que o R2 tinha na carga ou no último save: a base da contagem de alterações. */
  let baseline: MusicManifest | null = null;
  /** Versão do manifesto que esta aba carregou ou salvou por último (#93). */
  let baseVersion: BaseVersion = null;
  /** Faixa aberta no modal. */
  let selectedId: string | null = null;
  /** Linha que abriu o modal: o foco volta para ela ao fechar. */
  let openerId: string | null = null;
  let saving = false;
  let savedOnce = false;
  let uploading = 0;
  /** O que o último save deixou para o próximo refazer (`RetryPending`). */
  let retryPending: RetryPending = 'none';
  /** Chaves tiradas ou trocadas desde o último save; saem do bucket quando o save entra. */
  const pendingDeletes = new Set<string>();

  const listEl = requireEl(root, '[data-list]');
  const dialogBodyEl = requireEl(root, '[data-dialog-body]');
  // Fechar o modal (Esc, X, Concluir ou fundo) devolve o foco à linha que o abriu.
  const dialog = bindAdminDialog(requireEl<HTMLDialogElement>(root, '[data-track-dialog]'), () => {
    const back = openerId;
    selectedId = null;
    openerId = null;
    dialogBodyEl.innerHTML = '';
    renderList();
    focusRow(listEl, back);
  });
  const saveBtn = requireEl<HTMLButtonElement>(root, '[data-action="save"]');
  const saveStatus = requireEl(root, '[data-save-status]');
  const modeSelect = requireEl<HTMLSelectElement>(root, '[data-field="mode"]');
  const uploadInput = requireEl<HTMLInputElement>(root, '[data-upload-input]');
  const countEl = root.querySelector('[data-total-count]');
  const r2StatusEl = root.querySelector('[data-r2-status]');

  const toast = (message: string, state: ToastState, durationMs?: number) =>
    showToast(root, message, state, durationMs);

  function syncSaveState() {
    modeSelect.disabled = !manifest;
    lockFileInputs(root, saving);
    uploadInput.disabled = !manifest || saving;
    if (manifest) {
      modeSelect.value = manifest.mode;
    }
    syncSaveControls(saveBtn, saveStatus, {
      changes: manifest && baseline ? musicChangeCount(baseline, manifest) : 0,
      saving,
      blocked: uploading > 0,
      loaded: Boolean(manifest),
      retryPending,
      savedOnce,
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
    const rows = current.order.map((id, index) => rowMarkup(current, id, index)).join('');
    listEl.innerHTML = dataTableMarkup({
      caption: 'Faixas do player do site, na ordem de reprodução',
      columns: MUSIC_COLUMNS,
      rows,
      emptyLabel:
        'Nenhuma faixa. Envie arquivos .mp3 ou .ogg — o player do site só aparece com pelo menos uma.',
    });
  }

  /** A linha da faixa `id` (`index` na ordem): a mesma na tabela inteira e na troca só dela (#593). */
  function rowMarkup(current: MusicManifest, id: string, index: number): string {
    const track = current.items[id];
    return track
      ? musicRowMarkup(
          track,
          index + 1,
          id === selectedId,
          current.mode === 'single' && index === 0
        )
      : '';
  }

  /** Tudo o que depende da lista: tabela e Salvar. */
  function refresh() {
    renderList();
    syncSaveState();
  }

  /** O `refresh` de quem digita no modal (#593): troca só a linha da faixa aberta. */
  function refreshOpenRow() {
    const current = manifest;
    const id = selectedId;
    const markup = current && id ? rowMarkup(current, id, current.order.indexOf(id)) || null : null;
    if (!id || !refreshRow(listEl, id, markup)) {
      renderList();
    }
    syncSaveState();
  }

  /** Redesenha o modal e devolve o foco ao botão que a redesenhou (Anterior, Próxima). */
  function renderDialog(focusAction?: string) {
    const track = manifest && selectedId ? manifest.items[selectedId] : null;
    dialogBodyEl.innerHTML = track && manifest ? musicDialogMarkup(track, manifest.order) : '';
    lockFileInputs(dialogBodyEl, saving);
    if (focusAction) {
      dialogBodyEl.querySelector<HTMLElement>(`[data-action="${focusAction}"]`)?.focus();
    }
  }

  function openTrack(id: string) {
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
  }

  function moveTrack(dir: -1 | 1) {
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
    const next = stepInDialog(manifest.order, manifest.order, selectedId, dir, 'faixa', toast);
    if (!next) {
      return;
    }
    selectedId = next;
    renderDialog(action);
    renderList();
  }

  function removeOpenTrack() {
    const track = manifest && selectedId ? manifest.items[selectedId] : null;
    if (!manifest || !track) {
      return;
    }
    if (!window.confirm(`Tirar “${track.title}” da lista? O arquivo sai do bucket ao salvar.`)) {
      return;
    }
    // O foco volta para a faixa que ficou no lugar da tirada.
    openerId = rowAfterRemoval(manifest.order, manifest.order, track.id);
    const items = { ...manifest.items };
    delete items[track.id];
    pendingDeletes.add(track.key);
    manifest = { ...manifest, order: manifest.order.filter((entry) => entry !== track.id), items };
    dialog.close();
    refresh();
    toast('Faixa removida da lista. Salve para apagar do bucket.', 'success');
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

  /** Envio de arquivo: o Salvar fica desligado até o upload acabar. */
  async function whileUploading(task: () => Promise<void>) {
    uploading += 1;
    syncSaveState();
    try {
      await task();
    } finally {
      uploading -= 1;
      syncSaveState();
    }
  }

  async function addFiles(files: File[]) {
    let added = 0;
    await whileUploading(async () => {
      for (const file of files) {
        if (!manifest) {
          return;
        }
        const title = titleFromFileName(file.name);
        const baseId = uniqueId(slugify(title), new Set(Object.keys(manifest.items)));
        try {
          const { key, ext, duration } = await uploadTrackFile(file, baseId);
          // Relê a lista depois do envio: o modo, a ordem e as faixas podem ter mudado nele.
          const latest = manifest;
          if (!latest) {
            return;
          }
          const id = uniqueId(baseId, new Set(Object.keys(latest.items)));
          const track: MusicTrack = { id, key, ext, title, ...(duration ? { duration } : {}) };
          manifest = {
            ...latest,
            order: [...latest.order, id],
            items: { ...latest.items, [id]: track },
          };
          added += 1;
          refresh();
        } catch (err) {
          toast(err instanceof Error ? err.message : `Falha ao enviar ${file.name}.`, 'error');
        }
      }
    });
    if (added > 0) {
      toast(
        added === 1
          ? 'Faixa enviada. Salve para publicar.'
          : `${added} faixas enviadas. Salve para publicar.`,
        'success'
      );
    }
  }

  async function replaceFile(track: MusicTrack, file: File) {
    await whileUploading(async () => {
      try {
        const { key, ext, duration } = await uploadTrackFile(file, track.id);
        // A faixa pode ter saído da lista durante o envio: o arquivo novo sai do bucket no save.
        if (manifest?.items[track.id] !== track) {
          pendingDeletes.add(key);
          return;
        }
        pendingDeletes.add(track.key);
        pendingDeletes.delete(key);
        track.key = key;
        track.ext = ext;
        if (duration) {
          track.duration = duration;
        } else {
          delete track.duration;
        }
        if (track.id === selectedId) {
          renderDialog();
          refocusFileField(dialogBodyEl, '[data-field="file"]');
        }
        refresh();
        toast('Arquivo trocado. Salve para publicar.', 'success');
      } catch (err) {
        toast(err instanceof Error ? err.message : 'Falha ao enviar.', 'error');
      }
    });
  }

  /**
   * Apaga do bucket as faixas tiradas ou trocadas; devolve as chaves que ficaram. `saved` é o
   * manifesto gravado: a chave que ele usa fica no bucket. Só sai da fila a chave viva na lista
   * **atual**; a de uma faixa tirada durante o save continua nela para o próximo (#461).
   */
  async function deleteRemoved(saved: MusicManifest): Promise<string[]> {
    const savedKeys = trackKeys(saved);
    const currentKeys = manifest ? trackKeys(manifest) : savedKeys;
    const failed: string[] = [];
    for (const key of [...pendingDeletes]) {
      if (currentKeys.has(key)) {
        pendingDeletes.delete(key);
        continue;
      }
      if (savedKeys.has(key)) {
        continue;
      }
      try {
        await deleteMedia(key);
        pendingDeletes.delete(key);
      } catch {
        failed.push(key);
      }
    }
    return failed;
  }

  async function save() {
    const current = manifest;
    if (saving || uploading > 0 || !current) {
      return;
    }
    saving = true;
    syncSaveState();
    const retry = await saveAndPrune(
      current,
      async (saved) => {
        parseMusicManifest(saved);
        baseVersion = await putCatalog('music', saved, baseVersion);
        baseline = saved;
        savedOnce = true;
      },
      deleteRemoved,
      toast
    );
    retryPending = retry ?? retryPending;
    saving = false;
    syncSaveState();
  }

  async function load() {
    try {
      ({ manifest, version: baseVersion } = await loadManifest());
      baseline = structuredClone(manifest);
      retryPending = 'none';
      setR2Status(r2StatusEl, true);
      refresh();
    } catch {
      manifest = null;
      baseline = null;
      selectedId = null;
      setR2Status(r2StatusEl, false);
      if (countEl) {
        countEl.textContent = '0';
      }
      listEl.innerHTML =
        '<div class="board__error">Não foi possível carregar a música do R2. <button type="button" class="board__btn" data-action="retry">Tentar de novo</button></div>';
      syncSaveState();
    }
  }

  const actions: Record<string, Action> = {
    'move-up': () => moveTrack(-1),
    'move-down': () => moveTrack(1),
    prev: () => step(-1, 'prev'),
    next: () => step(1, 'next'),
    delete: removeOpenTrack,
    save,
  };

  root.addEventListener('click', (event) => {
    const el = event.target as HTMLElement;
    const target = el.closest('[data-action]');
    if (target instanceof HTMLElement) {
      const action = target.dataset.action ?? '';
      if (action === 'retry') {
        void load();
      } else if (action === 'select') {
        openTrack(target.dataset.id ?? '');
      } else if (manifest && actions[action]) {
        void actions[action]();
      }
      return;
    }
    // A linha inteira abre a faixa; o botão da coluna Faixa é o caminho do teclado.
    const row = el.closest('tr[data-item]');
    if (row instanceof HTMLElement && row.dataset.item) {
      openTrack(row.dataset.item);
    }
  });

  dialogBodyEl.addEventListener('submit', (event) => event.preventDefault());

  root.addEventListener('change', async (event) => {
    const field = event.target;
    if (field === modeSelect && manifest) {
      manifest = { ...manifest, mode: modeSelect.value as MusicMode };
      refresh();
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
    if (field === uploadInput) {
      await withUploadIndicator(field, files, () => addFiles(files));
      return;
    }
    const track = selectedId && manifest ? manifest.items[selectedId] : null;
    const file = files[0];
    if (track && file && field.dataset.field === 'file') {
      await withUploadIndicator(field, [file], () => replaceFile(track, file));
    }
  });

  root.addEventListener('input', (event) => {
    const field = event.target;
    if (!(field instanceof HTMLInputElement) || field.type === 'file') {
      return;
    }
    const track = selectedId && manifest ? manifest.items[selectedId] : null;
    const name = field.dataset.field;
    if (!track || (name !== 'title' && name !== 'artist' && name !== 'credit')) {
      return;
    }
    const value = field.value;
    if (name === 'title') {
      track.title = value || track.id;
      const heading = dialogBodyEl.querySelector('[data-dialog-title]');
      if (heading) {
        heading.textContent = track.title;
      }
    } else if (value.trim()) {
      track[name] = value;
    } else {
      delete track[name];
    }
    refreshOpenRow();
  });

  syncSaveState();
  await load();
}
