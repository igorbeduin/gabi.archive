import {
  type ColagensItem,
  type ColagensManifest,
  migrateColagensBackground,
  parseColagensManifest,
  resolveMediaImageUrl,
} from '@gabi/catalog';
// Imports relativos, como o `site-board.ts`: o teste unitário importa o markup daqui.
import {
  type BaseVersion,
  fetchCatalogFromR2,
  pruneMedia,
  putCatalog,
  uploadMedia,
} from './admin-api';
import {
  bindAdminDialog,
  DIALOG_STEP_BUTTONS,
  dialogHeadMarkup,
  dialogNavMarkup,
  dialogOrderMarkup,
} from './admin-dialog';
import { escapeHtml, showToast, type ToastState, uniqueId } from './board-ui';
import { uploadColagensPiece } from './colagens-upload';
import {
  countListChanges,
  type DataTableColumn,
  dataTableMarkup,
  pieceCellMarkup,
  positionLabel,
} from './data-table';
import { documentVersion } from './document-version';
import { createMediaJanitor } from './media-janitor';
import { readImageSize } from './media-keys';
import { encodeWebp } from './still-upload';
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
  saveAndPrune,
  setR2Status,
  stepInDialog,
  syncSaveControls,
  withUploadIndicator,
} from './table-board';

/**
 * Quadro das Colagens (#411): tabela na largura toda e edição da peça num modal, no padrão do
 * Acervo (#379). Cada peça só tem arquivo e título (#407): a posição no palco se ajusta
 * arrastando na página /colagens. O markup é puro (sem DOM), para o teste unitário; o modal só
 * edita o estado local, e o Salvar do cabeçalho grava no R2.
 */

export const COLAGENS_COLUMNS: readonly DataTableColumn[] = [
  { label: 'Nº', className: 'data-table__num' },
  { label: 'Peça' },
];

/** Id do título do modal (o `labelledby` do `AdminDialog` no `ColagensBoard.astro`). */
export const COLAGENS_DIALOG_TITLE_ID = 'colagens-dialog-title';

export const STAGE_POSITION_HINT = 'A posição no palco se ajusta arrastando na página /colagens.';

/** Peça nova ainda sem arquivo: o save recusa até o envio. */
export function isPendingPiece(item: ColagensItem): boolean {
  return item.key.endsWith('/pending.jpg');
}

export function previewSrc(item: ColagensItem): string {
  if (isPendingPiece(item)) {
    return '';
  }
  try {
    return resolveMediaImageUrl(item.key, item.ext);
  } catch {
    return '';
  }
}

/** Imagem da peça; o alt é o título (#384). */
export function piecePreviewMarkup(item: ColagensItem, emptyLabel: string, lazy = false): string {
  const src = previewSrc(item);
  if (!src) {
    return `<div class="board__media-empty">${escapeHtml(emptyLabel)}</div>`;
  }
  const size = `width="${item.width}" height="${item.height}"`;
  return `<img src="${escapeHtml(src)}" alt="${escapeHtml(item.title || item.id)}" ${size}${lazy ? ' loading="lazy"' : ''} />`;
}

/** Linha da tabela: Nº (posição no catálogo) e Peça (miniatura inteira, título e id). */
export function colagensRowMarkup(item: ColagensItem, position: number, selected: boolean): string {
  return [
    `<tr class="data-table__row${selected ? ' is-selected' : ''}" data-item="${escapeHtml(item.id)}">`,
    `<td class="data-table__num">${position}</td>`,
    pieceCellMarkup(
      item.id,
      item.title || item.id,
      piecePreviewMarkup(item, 'Sem arquivo', true),
      'contain'
    ),
    '</tr>',
  ].join('');
}

/** Modal da peça: posição, ↑ ↓ e Apagar; prévia, arquivo, título e a dica do palco. */
export function colagensDialogMarkup(item: ColagensItem, order: readonly string[]): string {
  const hasFile = Boolean(previewSrc(item));
  // Sem quebras de linha nem recuo dentro do markup: é texto que vai inteiro para o bundle.
  return [
    '<form class="dialog-form" data-dialog-form>',
    dialogHeadMarkup(COLAGENS_DIALOG_TITLE_ID, item.title || item.id),
    dialogOrderMarkup(positionLabel(order, item.id), 'Apagar peça'),
    `<div class="dialog-form__preview" data-preview>${piecePreviewMarkup(item, 'Envie o arquivo')}</div>`,
    `<label class="edit-form__label">${hasFile ? 'Trocar arquivo' : 'Enviar arquivo'}`,
    '<input type="file" accept="image/jpeg,image/png,image/webp,image/avif" data-field="file" /></label>',
    '<label class="edit-form__label">Título',
    `<input type="text" data-field="title" value="${escapeHtml(item.title)}" /></label>`,
    `<p class="edit-form__hint" data-stage-hint>${escapeHtml(STAGE_POSITION_HINT)}</p>`,
    `<p class="edit-form__hint">id: <code>${escapeHtml(item.id)}</code></p>`,
    dialogNavMarkup(DIALOG_STEP_BUTTONS),
    '</form>',
  ].join('');
}

type Action = () => void | Promise<void>;

export async function mountColagensBoard(root: HTMLElement): Promise<void> {
  let manifest: ColagensManifest | null = null;
  /** O que o R2 tinha na carga ou no último save: a base da contagem de alterações. */
  let baseline: ColagensManifest | null = null;
  /** Versão do manifesto que esta aba carregou ou salvou por último (#93). */
  let baseVersion: BaseVersion = null;
  const janitor = createMediaJanitor(pruneMedia);
  /** Peça aberta no modal. */
  let selectedId: string | null = null;
  /** Linha que abriu o modal: o foco volta para ela ao fechar. */
  let openerId: string | null = null;
  let search = '';
  let saving = false;
  let savedOnce = false;
  /** O que o último save deixou para o próximo refazer (`RetryPending`). */
  let retryPending: RetryPending = 'none';

  const listEl = requireEl(root, '[data-list]');
  const dialogBodyEl = requireEl(root, '[data-dialog-body]');
  // Fechar o modal (Esc, X, Concluir ou fundo) devolve o foco à linha que o abriu.
  const dialog = bindAdminDialog(requireEl<HTMLDialogElement>(root, '[data-piece-dialog]'), () => {
    const back = openerId;
    selectedId = null;
    openerId = null;
    dialogBodyEl.innerHTML = '';
    renderList();
    focusRow(listEl, back);
  });
  const saveBtn = requireEl<HTMLButtonElement>(root, '[data-action="save"]');
  const newBtn = requireEl<HTMLButtonElement>(root, '[data-action="new"]');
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
    newBtn.disabled = !manifest;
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
      if (!item) {
        return false;
      }
      return !q || [item.title, item.id].join(' ').toLowerCase().includes(q);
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
      caption: 'Peças das Colagens, na ordem do catálogo',
      columns: COLAGENS_COLUMNS,
      rows,
      emptyLabel: 'Nenhuma peça aqui.',
    });
  }

  /** A linha da peça `id`: a mesma na tabela inteira e na troca só da linha aberta (#593). */
  function rowMarkup(current: ColagensManifest, id: string, position: number): string {
    return colagensRowMarkup(current.items[id] as ColagensItem, position, id === selectedId);
  }

  /** Tudo o que depende da lista: tabela e Salvar. */
  function refresh() {
    renderList();
    syncSaveState();
  }

  /**
   * O `refresh` de quem digita no modal (#593): troca só a linha da peça aberta, sem recriar as
   * miniaturas; se a edição a tirou da busca (ou a trouxe de volta), refaz a lista.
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

  /** Redesenha o modal e devolve o foco ao botão que a redesenhou (Anterior, Próxima). */
  function renderDialog(focusAction?: string) {
    const item = manifest && selectedId ? manifest.items[selectedId] : null;
    dialogBodyEl.innerHTML = item && manifest ? colagensDialogMarkup(item, manifest.order) : '';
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
  }

  /** "Nova peça" cria a peça no topo da lista e já abre o modal dela. */
  function addPiece() {
    if (!manifest) {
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
    if (!window.confirm(`Apagar “${item.title || item.id}”?`)) {
      return;
    }
    // O foco volta para a linha visível que ficou no lugar da apagada (#427).
    openerId = rowAfterRemoval(manifest.order, visibleIds(), item.id);
    const items = { ...manifest.items };
    delete items[item.id];
    manifest = { ...manifest, order: manifest.order.filter((entry) => entry !== item.id), items };
    dialog.close();
    refresh();
    toast('Peça removida da lista. Salve para gravar.', 'success');
  }

  async function save() {
    const current = manifest;
    if (saving || !current) {
      return;
    }
    const pending = current.order.some((id) => {
      const item = current.items[id];
      return item ? isPendingPiece(item) : false;
    });
    if (pending) {
      toast('Envie o arquivo de cada peça nova antes de salvar.', 'error');
      return;
    }
    saving = true;
    syncSaveState();
    const retry = await saveAndPrune(
      current,
      async (saved) => {
        parseColagensManifest(saved);
        baseVersion = await putCatalog('colagens', saved, baseVersion);
        baseline = saved;
        savedOnce = true;
      },
      (saved) => janitor.afterSave({ colagens: saved }, { colagens: manifest ?? saved }),
      toast
    );
    retryPending = retry ?? retryPending;
    saving = false;
    syncSaveState();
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
    // As cópias menores eram do arquivo anterior (#696): o janitor as apaga no save, com ele.
    delete item.copies;
    if (!item.title) {
      item.title = item.id;
    }
    // A prévia aparece e o rótulo do campo passa de "Enviar arquivo" para "Trocar arquivo".
    if (item.id === selectedId) {
      renderDialog();
      refocusFileField(dialogBodyEl, '[data-field="file"]');
    }
    refresh();
    toast('Arquivo enviado.', 'success');
  }

  async function loadFromR2() {
    try {
      // Manifesto antigo com `background`: o céu entra como peça e o próximo
      // save grava sem o campo (#34).
      const raw = await fetchCatalogFromR2('colagens');
      manifest = migrateColagensBackground(parseColagensManifest(raw));
      baseline = structuredClone(manifest);
      baseVersion = await documentVersion(raw);
      janitor.reset({ colagens: manifest });
      retryPending = 'none';
      setR2Status(r2StatusEl, true);
      refresh();
    } catch {
      manifest = null;
      baseline = null;
      selectedId = null;
      setR2Status(r2StatusEl, false);
      renderLoadError();
    }
  }

  const actions: Record<string, Action> = {
    'move-up': () => movePiece(-1),
    'move-down': () => movePiece(1),
    prev: () => step(-1, 'prev'),
    next: () => step(1, 'next'),
    new: addPiece,
    delete: deleteOpenPiece,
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
        openPiece(target.dataset.id ?? '');
      } else if (manifest && actions[action]) {
        void actions[action]();
      }
      return;
    }
    // A linha inteira abre a peça; o botão da coluna Peça é o caminho do teclado.
    const row = el.closest('tr[data-item]');
    if (row instanceof HTMLElement && row.dataset.item) {
      openPiece(row.dataset.item);
    }
  });

  dialogBodyEl.addEventListener('submit', (event) => event.preventDefault());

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
    if (!item || field.dataset.field !== 'title') {
      return;
    }
    item.title = field.value;
    const heading = dialogBodyEl.querySelector('[data-dialog-title]');
    if (heading) {
      heading.textContent = item.title || item.id;
    }
    refreshOpenRow();
  });

  root.addEventListener('change', async (event) => {
    const field = event.target;
    if (!(field instanceof HTMLInputElement) || field.dataset.field !== 'file') {
      return;
    }
    const file = field.files?.[0];
    const item = selectedId && manifest ? manifest.items[selectedId] : null;
    if (!file || !item) {
      return;
    }
    try {
      await withUploadIndicator(field, [file], () => replaceFile(item, file));
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Falha no upload.', 'error');
    }
  });

  if (searchInput instanceof HTMLInputElement) {
    searchInput.value = '';
  }
  // Miniatura e prévia quebradas viram "Falha ao carregar", como nos outros quadros (#464).
  bindBrokenImageFallback(listEl);
  bindBrokenImageFallback(dialogBodyEl);

  syncSaveState();
  await loadFromR2();
}
