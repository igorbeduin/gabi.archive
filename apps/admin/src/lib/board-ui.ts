import { isLocalizedObject, type Locale, type LocalizedText } from '@gabi/catalog';
import type { DescriptionField } from './archive-extras';
import type { TextBlockField } from './showcase-items';

/**
 * Toast de save. O site lê o banco a cada requisição (ADR 011), então o save
 * já está no ar; os arquivos removidos ou trocados saem do bucket logo depois
 * (#60, `lib/media-janitor.ts`).
 */
export const SAVED_TOAST = 'Salvo no R2. O site já mostra a versão nova.';

/** Toast quando o save entrou mas parte dos arquivos antigos ficou no bucket. */
export function leftoverMediaToast(failed: readonly string[]): string {
  const shown = failed.slice(0, 3).join(', ');
  const more = failed.length > 3 ? ` e mais ${failed.length - 3}` : '';
  return `Salvo no R2, mas ${failed.length} arquivo(s) antigo(s) não saíram do bucket (${shown}${more}). Salve de novo para tentar.`;
}

const HTML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/**
 * Texto do banco ou do usuário → HTML (invariante 5): seguro no conteúdo e em atributo entre
 * aspas duplas ou simples (#458). Atributo sem aspas nenhum escape segura; o
 * `raw-html-sinks.test.ts` reprova os dois casos fora das aspas duplas no admin.
 */
export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => HTML_ESCAPES[ch] ?? ch);
}

/**
 * Botão "Tirar" de uma linha: o X, com o que sai no `aria-label` (escapado). `attrs` é markup
 * confiável, montado aqui com constantes e índices, nunca texto do banco.
 */
export function removeButton(attrs: string, label: string): string {
  return `<button type="button" class="board__btn board__btn--icon" ${attrs} aria-label="${escapeHtml(label)}"><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false"><path d="M6 6l12 12M18 6 6 18" /></svg></button>`;
}

/**
 * Botão "Copiar" de uma cor (#849): copia `hex` (sempre um hex validado, a cor em vigor) para a área
 * de transferência; quem copia é `copyHex`. `of` completa o nome acessível ("de “About me”"), em
 * texto puro (escapado aqui). O nome começa com o texto visível, "Copiar" (WCAG 2.5.3).
 */
export function copyHexButton(hex: string, of: string): string {
  return `<button type="button" class="board__btn" data-action="copy-hex" data-hex="${hex}" aria-label="${escapeHtml(`Copiar o hex ${of}`)}">Copiar</button>`;
}

/** Mensagem do toast depois de copiar (#849), com o hex copiado. */
export function copiedHexMessage(hex: string): string {
  return `Copiado: ${hex}`;
}

/** Mensagem do toast quando o navegador não deixa copiar (#849): o hex fica à vista. */
export function copyHexFailedMessage(hex: string): string {
  return `Não deu para copiar. O hex é ${hex}.`;
}

/**
 * Copia o hex do botão "Copiar" (`copyHexButton`) e avisa no toast (e na região viva dele). `false`
 * quando o botão não é de copiar.
 */
export function copyHex(root: HTMLElement, button: HTMLElement): boolean {
  const hex = button.dataset.hex;
  if (button.dataset.action !== 'copy-hex' || hex === undefined) {
    return false;
  }
  const done = () => showToast(root, copiedHexMessage(hex), 'success');
  const failed = () => showToast(root, copyHexFailedMessage(hex), 'error', 5000);
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(hex).then(done, failed);
  } else {
    failed();
  }
  return true;
}

/**
 * O seletor (`type="color"`) e o hex (`type="text"`) de uma cor dentro de `row`: o seletor e o
 * exemplo do hex mostram `shown`, o hex recebe `typed` e o `aria-invalid`. `source`, o campo editado,
 * não é reescrito (o cursor não pula); sem `source` (a mudança veio de fora), o hex não é reescrito.
 * O "Copiar" da linha (#849) passa a copiar `shown`.
 */
export function syncColorPair(
  row: Element | null | undefined,
  shown: string,
  typed: string,
  invalid: boolean,
  source: HTMLInputElement | null
): void {
  row?.querySelector('[data-action="copy-hex"]')?.setAttribute('data-hex', shown);
  for (const input of row?.querySelectorAll('input') ?? []) {
    if (input.type === 'color' && input !== source) {
      input.value = shown;
    }
    if (input.type !== 'text') {
      continue;
    }
    if (input !== source && source !== null) {
      input.value = typed;
    }
    input.placeholder = shown;
    if (invalid) {
      input.setAttribute('aria-invalid', 'true');
    } else {
      input.removeAttribute('aria-invalid');
    }
  }
}

/** Placeholder do campo EN vazio: o site mostra o português (ADR 013). */
export const EN_FALLBACK_HINT = 'usa o PT';

/**
 * O texto gravado em `locale`, sem cair no PT como o `localize`: o campo EN
 * do admin mostra o que está no banco, e vazio quando ainda não há tradução.
 */
export function storedText(value: LocalizedText | undefined, locale: Locale): string {
  if (value === undefined) {
    return '';
  }
  if (!isLocalizedObject(value)) {
    return locale === 'pt' ? value : '';
  }
  return (locale === 'pt' ? value.pt : value.en) ?? '';
}

/**
 * Um campo traduzível (modais e Sobre e contato, por isso `edit-form__*`, #487): PT em
 * `data-field="<field>"` e EN ao lado em `data-field="<field>-en"` (#72).
 */
export function localizedInputs(field: string, label: string, value: LocalizedText): string {
  return `<div class="edit-form__locales">
        <label class="edit-form__label"><span>${escapeHtml(label)} <span class="edit-form__locale">PT</span></span>
          <input type="text" data-field="${escapeHtml(field)}" value="${escapeHtml(storedText(value, 'pt'))}" />
        </label>
        <label class="edit-form__label"><span>${escapeHtml(label)} <span class="edit-form__locale">EN</span></span>
          <input type="text" data-field="${escapeHtml(field)}-en" value="${escapeHtml(storedText(value, 'en'))}" placeholder="${EN_FALLBACK_HINT}" />
        </label>
      </div>`;
}

/**
 * Como `localizedInputs`, com textarea: uma linha do texto por linha (#130).
 * O campo EN fica em `data-field="<field>-en"`.
 */
export function localizedTextareas(
  field: string,
  label: string,
  pt: string,
  en: string,
  rows = 4
): string {
  // Idioma e placeholder entram crus no markup: só as constantes (#458).
  const area = (
    name: string,
    locale: 'PT' | 'EN',
    value: string,
    placeholder: typeof EN_FALLBACK_HINT | '' = ''
  ) =>
    `<label class="edit-form__label"><span>${escapeHtml(label)} <span class="edit-form__locale">${locale}</span></span>
          <textarea rows="${rows}" data-field="${escapeHtml(name)}"${placeholder ? ` placeholder="${placeholder}"` : ''}>${escapeHtml(value)}</textarea>
        </label>`;
  return `<div class="edit-form__locales">
        ${area(field, 'PT', pt)}
        ${area(`${field}-en`, 'EN', en, EN_FALLBACK_HINT)}
      </div>`;
}

/** Id do contador: só constantes e o índice do bloco, porque entra cru no HTML (#458). */
export type CountId = `archive-${DescriptionField}-count` | `${TextBlockField}-${number}-count`;

/**
 * Contador "N / limite" de um campo com `maxlength` (#417, #474), colado logo depois do
 * campo, sem espaço (`syncCount` atualiza o `nextSibling`), que aponta para ele com
 * `aria-describedby`. Não é região viva: anunciar a cada tecla atrapalha; o leitor de tela lê
 * o contador ao entrar no campo.
 */
export function countMarkup(id: CountId, length: number, max: number): string {
  return `<span class="dialog-form__count" id="${id}">${length} / ${max}</span>`;
}

/** Atualiza o contador do campo que acabou de mudar (o mesmo "N / limite"), sem redesenhar. */
export function syncCount(field: HTMLInputElement | HTMLTextAreaElement): void {
  const count = field.nextSibling;
  if (count) {
    count.textContent = `${field.value.length} / ${field.maxLength}`;
  }
}

const toastTimers = new WeakMap<HTMLElement, number>();
const liveTimers = new WeakMap<HTMLElement, number>();

/**
 * Pausa entre esvaziar a região viva do toast e escrever a mensagem (#579): o leitor de tela vê
 * duas mudanças, e a mesma mensagem duas vezes seguidas ("Salvo no R2" no segundo save) é
 * anunciada de novo. Também deixa a região do modal registrada, vazia, antes do texto quando o
 * modal abre junto com o toast.
 */
export const TOAST_LIVE_DELAY_MS = 100;

/**
 * Estado do toast (#403): `success` para o que deu certo ou só informa, `error` para o que falhou
 * ou foi recusado e pede uma ação. A cor é a mesma nos dois (fundo preto do tema "Colagem", #541);
 * o estado vai só em `data-state`.
 *
 * Quem fala é uma região viva (`[data-toast-live]`, `role="status" aria-live="polite"`), fixa e na
 * árvore de acessibilidade desde o carregamento, fora do popover do toast (#579, `BoardToast`): o
 * popover entra e sai da árvore a cada mensagem, e o VoiceOver e o JAWS podem não anunciar uma
 * região que acabou de entrar. Os erros também são educados: o VoiceOver e o JAWS guardam a
 * politeness de quando registraram a região, e trocar o `aria-live` antes do texto não é anunciado
 * de forma confiável (#403); educado, o erro do save é lido logo depois do que o leitor está
 * falando, sem cortar a pessoa no meio, e o formulário continua como estava.
 */
export type ToastState = 'success' | 'error';

/**
 * A região viva que fala agora: a do modal aberto (com `showModal()` o resto da página fica inerte,
 * fora da árvore) ou, sem modal, a do quadro. Premissa: um modal por quadro (cada `AdminDialog`
 * tem a sua região). Com mais de um `dialog[open]`, vale o último na ordem do documento.
 */
export function toastLiveRegion(root: ParentNode): HTMLElement | null {
  let board: HTMLElement | null = null;
  let dialog: HTMLElement | null = null;
  for (const region of root.querySelectorAll<HTMLElement>('[data-toast-live]')) {
    const owner = region.closest('dialog');
    if (!owner) {
      board ??= region;
    } else if (owner.open) {
      dialog = region;
    }
  }
  return dialog ?? board;
}

/**
 * Esvazia as regiões vivas do toast e, depois de `TOAST_LIVE_DELAY_MS`, escreve na que fala. Também
 * anuncia o início de um save, envio ou busca (#794), sem região viva nova: o toast do resultado
 * que vier depois cancela o anúncio que ainda não saiu.
 */
export function announceLive(root: HTMLElement, message: string): void {
  window.clearTimeout(liveTimers.get(root));
  for (const region of root.querySelectorAll<HTMLElement>('[data-toast-live]')) {
    region.textContent = '';
  }
  liveTimers.set(
    root,
    window.setTimeout(() => {
      const region = toastLiveRegion(root);
      if (region) {
        region.textContent = message;
      }
    }, TOAST_LIVE_DELAY_MS)
  );
}

/** `durationMs` maior para avisos que a pessoa precisa ler (ex.: o que falhou no save). */
export function showToast(
  root: HTMLElement,
  message: string,
  state: ToastState,
  durationMs = 2600
): void {
  announceLive(root, message);
  const toast = root.querySelector('[data-toast]');
  if (!(toast instanceof HTMLElement)) {
    return;
  }
  toast.dataset.state = state;
  // Toast em popover (quadros com modal, #379): sobe para a camada de cima, acima do modal aberto.
  // É só a camada visual (`aria-hidden`): sair e voltar da árvore não cala o anúncio (#579).
  if (toast.hasAttribute('popover') && typeof toast.showPopover === 'function') {
    if (toast.matches(':popover-open')) {
      toast.hidePopover();
    }
    toast.showPopover();
  }
  // Um toast anterior não pode esconder este antes da hora.
  window.clearTimeout(toastTimers.get(toast));
  toast.textContent = message;
  toast.classList.add('is-visible');
  toastTimers.set(
    toast,
    window.setTimeout(() => toast.classList.remove('is-visible'), durationMs)
  );
}

export function moveId(order: string[], id: string, dir: -1 | 1): string[] {
  return moveItem(order, order.indexOf(id), dir);
}

/** Troca o item `index` com o vizinho; fora dos limites, devolve a mesma lista. */
export function moveItem<T>(list: T[], index: number, dir: -1 | 1): T[] {
  const nextIndex = index + dir;
  if (
    !Number.isInteger(index) ||
    index < 0 ||
    index >= list.length ||
    nextIndex < 0 ||
    nextIndex >= list.length
  ) {
    return list;
  }
  const next = list.slice();
  const swap = next[index];
  next[index] = next[nextIndex];
  next[nextIndex] = swap;
  return next;
}

export function uniqueId(base: string, taken: Set<string>): string {
  if (!taken.has(base)) {
    return base;
  }
  let n = 2;
  while (taken.has(`${base}-${n}`)) {
    n += 1;
  }
  return `${base}-${n}`;
}

/** Add `id` to `selected` if missing, otherwise remove it. Mutates and returns the same Set. */
export function toggleInSet(selected: Set<string>, id: string): Set<string> {
  if (selected.has(id)) {
    selected.delete(id);
  } else {
    selected.add(id);
  }
  return selected;
}
