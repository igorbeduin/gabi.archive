/**
 * Ligação comum dos quadros em tabela + modal (Acervo #379, Colagens #411, Branding e Trabalhos
 * #412): o que eles fazem igual no DOM. A lógica pura fica em `./data-table`.
 */
import { reindexDatabase } from './admin-api';
import { leftoverMediaToast, moveId, SAVED_TOAST, type ToastState } from './board-ui';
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

/**
 * O que o próximo Salvar ainda tem de refazer depois de um save que gravou o documento (#461):
 * `none`, nada; `index`, o `db.json` não foi atualizado; `retry`, outra pendência (arquivos antigos
 * que ficaram no bucket, cases não gravados). Com pendência, o Salvar fica ligado.
 */
export type RetryPending = 'none' | 'index' | 'retry';

export interface SaveState {
  changes: number;
  saving: boolean;
  /** Catálogo carregado (sem ele, nada a salvar nem a dizer). */
  loaded: boolean;
  retryPending: RetryPending;
  savedOnce: boolean;
}

/** Salvar do cabeçalho (com a contagem) e o texto da barra do pé. */
export function syncSaveControls(button: HTMLButtonElement, status: HTMLElement, s: SaveState) {
  button.disabled = s.saving || !s.loaded || (s.changes === 0 && s.retryPending === 'none');
  button.textContent = saveLabel(s.changes);
  let text = s.savedOnce ? 'Alterações salvas.' : 'Sem alterações.';
  if (s.changes > 0) {
    text = unsavedLabel(s.changes);
  } else if (s.retryPending === 'index') {
    // O documento está no R2 e o db.json não: o toast diz o motivo (#461).
    text = 'Lista salva, índice pendente.';
  }
  status.textContent = s.loaded ? text : '';
}

/**
 * Envio e troca de arquivo ficam desligados enquanto um save está em andamento (#461): um arquivo
 * que entra no meio do save muda chaves que a poda calcula a partir do documento gravado, e pode
 * apagar do bucket mídia ainda referenciada. Desliga os campos de arquivo de `root`; o quadro chama
 * de novo a cada modal desenhado.
 */
export function lockFileInputs(root: HTMLElement, locked: boolean): void {
  for (const input of root.querySelectorAll<HTMLInputElement>('input[type="file"]')) {
    input.disabled = locked;
  }
}

/** Devolve o foco ao botão da linha `id` (ou à caixa da tabela, se a linha sumiu). */
export function focusRow(list: HTMLElement, id: string | null): void {
  const button = id
    ? list.querySelector<HTMLElement>(`[data-item="${CSS.escape(id)}"] [data-action="select"]`)
    : null;
  (button ?? list).focus();
}

/** Acerta os atributos de `current` pelos de `next`; um atributo igual não é regravado. */
function syncAttributes(current: Element, next: Element): void {
  for (const name of current.getAttributeNames()) {
    if (!next.hasAttribute(name)) {
      current.removeAttribute(name);
    }
  }
  for (const name of next.getAttributeNames()) {
    const value = next.getAttribute(name) ?? '';
    if (current.getAttribute(name) !== value) {
      current.setAttribute(name, value);
    }
  }
}

/**
 * Leva `current` a ficar igual a `next` mexendo só no que difere (#593): no mesmo elemento com o
 * mesmo número de filhos, acerta os atributos e compara filho a filho; no texto, troca o valor; no
 * resto, troca o nó. Um `<img>` com o mesmo `src` continua o mesmo nó e não recarrega.
 */
function patchNode(current: Node, next: Node): void {
  if (current.isEqualNode(next)) {
    return;
  }
  if (
    current instanceof Element &&
    next instanceof Element &&
    current.tagName === next.tagName &&
    current.childNodes.length === next.childNodes.length
  ) {
    syncAttributes(current, next);
    const nextChildren = [...next.childNodes];
    [...current.childNodes].forEach((child, index) => {
      patchNode(child, nextChildren[index] as Node);
    });
  } else if (current.nodeType === Node.TEXT_NODE && next.nodeType === Node.TEXT_NODE) {
    current.nodeValue = next.nodeValue;
  } else {
    current.parentNode?.replaceChild(next, current);
  }
}

/**
 * Atualiza só a linha `id` da tabela enquanto se digita no modal (#593), sem redesenhar as outras
 * nem recriar as miniaturas. `rowMarkup` é o markup da linha, do mesmo `*RowMarkup` que monta a
 * tabela (o texto do banco já sai escapado por ele), ou `null` quando a busca ou o filtro escondem
 * a linha. Devolve `false` quando a linha entrou ou saiu do que está visível: aí o quadro refaz a
 * lista inteira, na ordem.
 */
export function refreshRow(list: HTMLElement, id: string, rowMarkup: string | null): boolean {
  const row = list.querySelector(`tr[data-item="${CSS.escape(id)}"]`);
  if (!row || rowMarkup === null) {
    return !row && rowMarkup === null;
  }
  const template = document.createElement('template');
  template.innerHTML = rowMarkup;
  const next = template.content.firstElementChild;
  if (!next) {
    return false;
  }
  patchNode(row, next);
  return true;
}

/**
 * Depois de um upload que redesenhou o modal, devolve o foco ao campo de arquivo `selector` (#459):
 * o HTML novo troca o campo usado e o foco cai no `body`, e quem usa o teclado perde o lugar.
 * Só age quando o foco se perdeu; quem já foi para outro lugar durante o envio fica onde está.
 */
export function refocusFileField(dialogBody: HTMLElement, selector: string): void {
  const active = document.activeElement;
  if (active && active !== document.body) {
    return;
  }
  dialogBody.querySelector<HTMLElement>(`${selector}:not(:disabled)`)?.focus();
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

/** Aviso de ponta de Anterior/Próxima, com o substantivo de cada quadro (#464). */
const EDGE_NOTICES = {
  peça: ['Esta é a primeira peça da lista.', 'Esta é a última peça da lista.'],
  projeto: ['Este é o primeiro projeto da lista.', 'Este é o último projeto da lista.'],
  faixa: ['Esta é a primeira faixa da lista.', 'Esta é a última faixa da lista.'],
} as const;

/** O que a linha do quadro é: peça (Acervo, Colagens), projeto (Branding, Trabalhos), faixa (Música). */
export type BoardNoun = keyof typeof EDGE_NOTICES;

/** Anterior/Próxima do modal: o vizinho visível, ou o aviso de ponta da lista e `null`. */
export function stepInDialog(
  order: readonly string[],
  visible: readonly string[],
  id: string,
  dir: -1 | 1,
  noun: BoardNoun,
  toast: (message: string, state: ToastState) => void
): string | null {
  const next = neighborId(order, new Set(visible), id, dir);
  if (!next) {
    toast(EDGE_NOTICES[noun][dir < 0 ? 0 : 1], 'success');
  }
  return next;
}

/**
 * Save de um quadro: grava (`write`) uma cópia do documento tirada **antes** do PUT, reindexa o
 * `db.json` e só então tira do bucket o que saiu dela (`prune`), com o toast do resultado.
 *
 * A cópia (#461) é o que foi gravado de fato: o quadro a usa como base da contagem, e a poda
 * calcula a partir dela as chaves vivas no R2. Uma edição feita durante o PUT fica só no documento
 * do quadro e continua contada como alteração.
 *
 * Devolve o que o próximo Salvar deve refazer: `retry` com arquivos antigos que ficaram no bucket,
 * `index` com um reindex que falhou depois de o documento já estar no R2 (o toast diz "Salve de
 * novo para tentar"; o `write` já trocou a versão base, #93, então o próximo PUT parte do documento
 * gravado). `null` quando nem o documento foi gravado (a pendência anterior continua).
 */
export async function saveAndPrune<T>(
  current: T,
  write: (saved: T) => Promise<void>,
  prune: (saved: T) => Promise<string[]>,
  toast: (message: string, state: ToastState, durationMs?: number) => void
): Promise<RetryPending | null> {
  const saved = structuredClone(current);
  let step: 'write' | 'index' | 'prune' = 'write';
  try {
    await write(saved);
    step = 'index';
    // A lista já está no R2: se o índice falhar, o toast diz isso e o motivo (#204).
    await reindexAfterSave(reindexDatabase);
    step = 'prune';
    // Só depois do documento novo gravado: o que saiu dele sai do bucket.
    const leftover = await prune(saved);
    toast(
      leftover.length ? leftoverMediaToast(leftover) : SAVED_TOAST,
      leftover.length ? 'error' : 'success',
      leftover.length ? 10000 : undefined
    );
    return leftover.length > 0 ? 'retry' : 'none';
  } catch (err) {
    toast(err instanceof Error ? err.message : 'Falha ao salvar.', 'error');
    if (step === 'write') {
      return null;
    }
    return step === 'index' ? 'index' : 'retry';
  }
}

/**
 * Linha que recebe o foco depois de apagar `id`: a seguinte entre as visíveis (`visible`, com a
 * busca e o filtro), ou a anterior na ponta (#427). Sem busca nem filtro, `visible` é a `order`.
 */
export function rowAfterRemoval(
  order: readonly string[],
  visible: readonly string[],
  id: string
): string | null {
  const shown = new Set(visible);
  return neighborId(order, shown, id, 1) ?? neighborId(order, shown, id, -1);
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
