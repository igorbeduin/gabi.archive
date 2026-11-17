/**
 * Ligação comum dos quadros em tabela + modal (Acervo #379, Colagens #411, Branding e Trabalhos
 * #412): o que eles fazem igual no DOM. A lógica pura fica em `./data-table`.
 */
import { reindexDatabase } from './admin-api';
import { leftoverMediaToast, moveId, SAVED_TOAST } from './board-ui';
import { neighborId, positionLabel, saveLabel, unsavedLabel } from './data-table';
import { reindexAfterSave } from './index-update';

export function requireEl<T extends HTMLElement = HTMLElement>(
  root: HTMLElement,
  selector: string
): T {
  const el = root.querySelector(selector);
  if (!(el instanceof HTMLElement)) {
    throw new Error(`Falta ${selector} no quadro`);
  }
  return el as T;
}

/** Selo do R2 na barra do pé: "R2 conectado" quando o catálogo carregou. */
export function setR2Status(el: Element | null, connected: boolean): void {
  if (el instanceof HTMLElement) {
    el.textContent = connected ? 'R2 conectado' : 'R2 off';
    el.classList.toggle('is-connected', connected);
  }
}

export interface SaveState {
  changes: number;
  saving: boolean;
  /** Catálogo carregado (sem ele, nada a salvar nem a dizer). */
  loaded: boolean;
  /** Save que deixou arquivos antigos no bucket ou o índice sem atualizar: o Salvar fica ligado. */
  pendingPrune: boolean;
  savedOnce: boolean;
}

/** Salvar do cabeçalho (com a contagem) e o texto da barra do pé. */
export function syncSaveControls(button: HTMLButtonElement, status: HTMLElement, s: SaveState) {
  button.disabled = s.saving || !s.loaded || (s.changes === 0 && !s.pendingPrune);
  button.textContent = saveLabel(s.changes);
  let text = s.savedOnce ? 'Alterações salvas.' : 'Sem alterações.';
  if (s.changes > 0) {
    text = unsavedLabel(s.changes);
  }
  status.textContent = s.loaded ? text : '';
}

/** Devolve o foco ao botão da linha `id` (ou à caixa da tabela, se a linha sumiu). */
export function focusRow(list: HTMLElement, id: string | null): void {
  const button = id
    ? list.querySelector<HTMLElement>(`[data-item="${CSS.escape(id)}"] [data-action="select"]`)
    : null;
  (button ?? list).focus();
}

/** ↑ ↓ do modal: a ordem nova, com o "Posição N de M" já atualizado; `null` se não andou. */
export function moveInDialog(
  dialogBody: HTMLElement,
  order: string[],
  id: string,
  dir: -1 | 1
): string[] | null {
  const next = moveId(order, id, dir);
  if (next === order) {
    return null;
  }
  const position = dialogBody.querySelector('[data-position]');
  if (position) {
    position.textContent = positionLabel(next, id);
  }
  return next;
}

/** Anterior/Próxima do modal: o vizinho visível, ou o aviso de ponta da lista e `null`. */
export function stepInDialog(
  order: readonly string[],
  visible: readonly string[],
  id: string,
  dir: -1 | 1,
  toast: (message: string) => void
): string | null {
  const next = neighborId(order, new Set(visible), id, dir);
  if (!next) {
    toast(dir < 0 ? 'Esta é a primeira peça da lista.' : 'Esta é a última peça da lista.');
  }
  return next;
}

/**
 * O resto do save depois de gravar o documento (`write`): reindexa o `db.json` e só então tira do
 * bucket o que saiu dele (`prune`), com o toast do resultado.
 *
 * Devolve se ainda falta algo que o próximo Salvar deve tentar de novo (o Salvar fica ligado):
 * arquivos antigos que ficaram no bucket, ou um reindex que falhou depois de o documento já estar
 * no R2 (o toast diz "Salve de novo para tentar"; o `write` já trocou a versão base, #93, então o
 * próximo PUT parte do documento gravado). `null` quando nem o documento foi gravado.
 */
export async function saveAndPrune(
  write: () => Promise<void>,
  prune: () => Promise<string[]>,
  toast: (message: string, durationMs?: number) => void
): Promise<boolean | null> {
  let written = false;
  try {
    await write();
    written = true;
    // A lista já está no R2: se o índice falhar, o toast diz isso e o motivo (#204).
    await reindexAfterSave(reindexDatabase);
    // Só depois do documento novo gravado: o que saiu dele sai do bucket.
    const leftover = await prune();
    toast(
      leftover.length ? leftoverMediaToast(leftover) : SAVED_TOAST,
      leftover.length ? 10000 : undefined
    );
    return leftover.length > 0;
  } catch (err) {
    toast(err instanceof Error ? err.message : 'Falha ao salvar.');
    return written ? true : null;
  }
}

/** Linha que recebe o foco depois de apagar `id`: a seguinte, ou a anterior na ponta. */
export function rowAfterRemoval(order: readonly string[], id: string): string | null {
  const index = order.indexOf(id);
  return order[index + 1] ?? order[index - 1] ?? null;
}

/** Imagem que terminou quebrada vira o aviso "Falha ao carregar" (um listener por caixa). */
export function bindBrokenImageFallback(host: HTMLElement) {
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
      empty.className = 'board__media-empty';
      empty.textContent = 'Falha ao carregar';
      const replace = target.closest('picture') ?? target;
      replace.replaceWith(empty);
    },
    { capture: true }
  );
}
