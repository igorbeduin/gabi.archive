import {
  pairsWithNext,
  resolveMediaImageUrl,
  SHOWCASE_TEXT_MAX_LENGTH,
  SHOWCASE_TEXT_TITLE_MAX_LENGTH,
  type ShowcaseItem,
  type ShowcaseMediaItem,
  type ShowcaseTextItem,
  setLocalized,
} from '@gabi/catalog';
import { countMarkup, EN_FALLBACK_HINT, escapeHtml, moveItem, storedText } from './board-ui';

/**
 * A lista "Página do projeto" do modal de Branding e Trabalhos (#348, #412, ADR 017): mídias e
 * blocos de texto na ordem da página; cada item sobe, desce e sai junto com os outros.
 */

/**
 * A mídia que o envio de um anexo acrescenta à página do projeto. Sem o campo de largura (#374):
 * ele é obsoleto, toda mídia do case é de ponta a ponta (#357).
 */
export function newShowcaseMedia(
  type: ShowcaseMediaItem['type'],
  src: string,
  size: { width: number; height: number },
  formats?: ShowcaseMediaItem['formats']
): ShowcaseMediaItem {
  return { type, src, width: size.width, height: size.height, ...(formats ? { formats } : {}) };
}

/** Campos de um bloco de texto no modal de edição: título e texto, PT e EN. */
const TEXT_BLOCK_FIELDS = ['text-title', 'text-title-en', 'text-body', 'text-body-en'] as const;
export type TextBlockField = (typeof TEXT_BLOCK_FIELDS)[number];

export function isTextBlockField(field: string | undefined): field is TextBlockField {
  return (TEXT_BLOCK_FIELDS as readonly string[]).includes(field ?? '');
}

/**
 * Aplica a edição de um campo ao bloco de texto. Sem título em nenhum idioma, o campo `title` sai
 * do documento.
 */
export function editTextBlock(block: ShowcaseTextItem, field: TextBlockField, value: string) {
  const locale = field.endsWith('-en') ? 'en' : 'pt';
  if (field === 'text-body' || field === 'text-body-en') {
    block.text = setLocalized(block.text, locale, value);
    return;
  }
  const title = setLocalized(block.title ?? '', locale, value);
  if (storedText(title, 'pt') || storedText(title, 'en')) {
    block.title = title;
  } else {
    delete block.title;
  }
}

/**
 * Rótulo dos campos do bloco de texto: só as constantes, porque entra cru no `aria-label` (#458).
 */
type BlockLabel = `${'Título' | 'Texto'} do bloco (${'PT' | 'EN'})`;

/**
 * Um campo do bloco de texto (título em `input`, texto em `textarea`) com o `maxlength` do schema
 * (#369) e o contador "N / limite" logo depois, no `aria-describedby` (#474).
 */
function localeField(
  field: TextBlockField,
  index: number,
  value: string,
  label: BlockLabel,
  en: boolean,
  hint: 'Título (opcional)' | typeof EN_FALLBACK_HINT | '' = en ? EN_FALLBACK_HINT : ''
) {
  const body = field.includes('body');
  const max = body ? SHOWCASE_TEXT_MAX_LENGTH : SHOWCASE_TEXT_TITLE_MAX_LENGTH;
  const countId = `${field}-${index}-count` as const;
  const attrs = `data-field="${field}" data-index="${index}" maxlength="${max}" placeholder="${hint}" aria-label="${label}" aria-describedby="${countId}"`;
  const control = body
    ? `<textarea rows="4" ${attrs}>${escapeHtml(value)}</textarea>`
    : `<input type="text" ${attrs} value="${escapeHtml(value)}" />`;
  return `<label><span class="edit-form__locale">${en ? 'EN' : 'PT'}</span>${control}${countMarkup(countId, value.length, max)}</label>`;
}

function textRow(block: ShowcaseTextItem, index: number): string {
  const title = block.title ?? '';
  return [
    '<div class="dialog-form__media-alts">',
    localeField(
      'text-title',
      index,
      storedText(title, 'pt'),
      'Título do bloco (PT)',
      false,
      'Título (opcional)'
    ),
    localeField('text-title-en', index, storedText(title, 'en'), 'Título do bloco (EN)', true),
    localeField('text-body', index, storedText(block.text, 'pt'), 'Texto do bloco (PT)', false),
    localeField('text-body-en', index, storedText(block.text, 'en'), 'Texto do bloco (EN)', true),
    '</div>',
  ].join('');
}

/**
 * Miniatura de uma mídia do projeto (hover ou item da página): `<video>` mudo para vídeo, `<img>`
 * para o resto. O alt é o título do projeto (#384): as mídias não têm alt nem título próprio.
 */
export function mediaThumbMarkup(key: string, projectTitle: string): string {
  let src = key;
  try {
    src = resolveMediaImageUrl(key);
  } catch {
    // Chave fora do padrão: mostra a própria chave.
  }
  const url = escapeHtml(src);
  const label = escapeHtml(projectTitle);
  return /\.(mp4|webm)$/i.test(key)
    ? `<video src="${url}" muted playsinline preload="metadata" aria-label="${label}"></video>`
    : `<img src="${url}" alt="${label}" loading="lazy" />`;
}

/**
 * Lado a lado (#725): o item `index` pode formar uma linha com o seguinte? `on` quando já forma,
 * `off` quando pode formar e `null` quando não pode (texto, o último da lista, o vizinho é texto ou
 * a linha ficaria com três mídias).
 */
export function pairState(items: readonly ShowcaseItem[], index: number): 'on' | 'off' | null {
  const item = items[index];
  const next = items[index + 1];
  if (!item || item.type === 'text' || !next || next.type === 'text') {
    return null;
  }
  if (pairsWithNext(items, index)) {
    return 'on';
  }
  // Ligar formaria três numa linha: o item já é a segunda de um par, ou o seguinte abre outro.
  return pairsWithNext(items, index - 1) || pairsWithNext(items, index + 1) ? null : 'off';
}

function withoutPair(item: ShowcaseItem): ShowcaseItem {
  if (item.type === 'text' || !item.pairWithNext) {
    return item;
  }
  const { pairWithNext: _, ...rest } = item;
  return rest;
}

/**
 * Desfaz as linhas de duas que tocam os itens `touched` (a do próprio item e a do anterior que o
 * tem como par): subir, descer ou remover uma mídia a tira da linha, e o par nunca troca de
 * parceiro sozinho.
 */
function unpairTouched(items: ShowcaseItem[], touched: number[]): ShowcaseItem[] {
  const cut = new Set(touched.flatMap((i) => [i, i - 1]));
  return items.map((item, i) => (cut.has(i) ? withoutPair(item) : item));
}

/** Liga ou desliga "Lado a lado" do item `index` com o seguinte; `null` quando não pode. */
export function togglePair(items: ShowcaseItem[], index: number): ShowcaseItem[] | null {
  const state = pairState(items, index);
  if (state === null) {
    return null;
  }
  return items.map((item, i) =>
    i !== index || item.type === 'text'
      ? item
      : state === 'on'
        ? withoutPair(item)
        : { ...item, pairWithNext: true }
  );
}

function pairButton(items: readonly ShowcaseItem[], index: number): string {
  const state = pairState(items, index);
  if (state === null) {
    return '';
  }
  const n = index + 1;
  return `<button type="button" class="board__btn" data-action="pair-media" data-index="${index}" aria-pressed="${state === 'on'}" aria-label="Item ${n} lado a lado com o item ${n + 1}">Lado a lado</button>`;
}

/**
 * A linha de duas na lista (#725): a primeira tem `pairWithNext`, a segunda é a seguinte e diz ao
 * leitor de tela com quem está, já que o botão fica só na primeira.
 */
function pairMarkup(items: readonly ShowcaseItem[], index: number) {
  if (pairsWithNext(items, index)) {
    return { attr: ' data-pair="first"', note: '' };
  }
  return pairsWithNext(items, index - 1)
    ? {
        attr: ' data-pair="second"',
        note: `<span class="visually-hidden">(lado a lado com o item ${index})</span>`,
      }
    : { attr: '', note: '' };
}

function mediaRow(media: ShowcaseMediaItem, projectTitle: string): string {
  const fileName = media.src.split('/').pop() || media.src;
  return `<span class="project-page__thumb">${mediaThumbMarkup(media.src, projectTitle)}</span><span class="edit-form__hint">${escapeHtml(fileName)}</span>`;
}

/**
 * Os itens `<li>` da lista "Página do projeto" (#412), na ordem da página: o número, a miniatura
 * (mídia) ou os campos PT/EN (texto), ↑ ↓ e Remover.
 */
export function showcaseItemRows(items: ShowcaseItem[], projectTitle: string): string {
  const last = items.length - 1;
  return items
    .map((item, index) => {
      const isText = item.type === 'text';
      const n = index + 1;
      const pair = pairMarkup(items, index);
      return [
        `<li class="project-page__item" data-media-index="${index}"${isText ? ' data-media-text' : ''}${pair.attr}>`,
        `<span class="project-page__num">${n}</span>${pair.note}`,
        isText ? textRow(item, index) : mediaRow(item, projectTitle),
        pairButton(items, index),
        `<button type="button" class="board__btn" data-action="move-media-up" data-index="${index}" aria-label="Subir o item ${n}"${index === 0 ? ' disabled' : ''}>↑</button>`,
        `<button type="button" class="board__btn" data-action="move-media-down" data-index="${index}" aria-label="Descer o item ${n}"${index === last ? ' disabled' : ''}>↓</button>`,
        `<button type="button" class="board__btn board__btn--danger" data-action="remove-media" data-index="${index}" aria-label="Remover o item ${n}">Remover</button></li>`,
      ].join('');
    })
    .join('');
}

const plural = (count: number, one: string, many: string) =>
  count ? `${count} ${count === 1 ? one : many}` : '';

/** Coluna "Página do projeto" (#412): "11 imagens e 1 texto"; vazia, "só o hover". */
export function pageItemsLabel(items: readonly ShowcaseItem[]): string {
  const count = (type: string) => items.filter((item) => item.type === type).length;
  const parts = [
    plural(count('image') + count('gif'), 'imagem', 'imagens'),
    plural(count('video'), 'vídeo', 'vídeos'),
    plural(count('text'), 'texto', 'textos'),
  ].filter(Boolean);
  if (parts.length === 0) {
    return 'só o hover';
  }
  const tail = parts.pop();
  return parts.length ? `${parts.join(', ')} e ${tail}` : (tail as string);
}

/** Seção "Página do projeto" do modal (#412): a lista numerada e os botões de adicionar. */
export function projectPageMarkup(items: ShowcaseItem[], projectTitle: string, slug: string) {
  const rows = showcaseItemRows(items, projectTitle);
  return [
    '<section class="project-page" data-showcase-extras aria-labelledby="project-page-title">',
    `<h3 id="project-page-title">Página do projeto: ${escapeHtml(pageItemsLabel(items))}</h3>`,
    `<p class="edit-form__hint">O que aparece em /showcase/${escapeHtml(slug)}, nesta ordem. Linha em branco separa parágrafos.</p>`,
    `<ol class="project-page__list" data-media-list>${rows || '<li class="edit-form__hint">Nenhum item ainda.</li>'}</ol>`,
    '<div class="project-page__add"><label class="edit-form__label">Adicionar imagem ou vídeo',
    '<input type="file" accept="image/jpeg,image/png,image/webp,image/avif,image/gif,video/mp4,video/webm" data-action="add-media" /></label>',
    '<button type="button" class="board__btn" data-action="add-text">Adicionar texto</button></div></section>',
  ].join('');
}

/**
 * ↑ ↓ (`move-media-up`, `move-media-down`), Remover (`remove-media`), "Lado a lado"
 * (`pair-media`, #725) e "Adicionar texto" (`add-text`) da "Página do projeto": a lista nova e o
 * índice do item que fica com o foco. `null` quando nada muda (↑ no primeiro, ↓ no último, "Lado a
 * lado" onde não cabe). Subir, descer ou remover desfaz a linha de duas do item e do vizinho.
 */
export function editPageItems(
  items: ShowcaseItem[],
  action: string,
  index: number
): { items: ShowcaseItem[]; focus: number } | null {
  if (action === 'add-text') {
    return { items: [...items, { type: 'text', text: '' }], focus: items.length };
  }
  if (action === 'pair-media') {
    const next = togglePair(items, index);
    return next ? { items: next, focus: index } : null;
  }
  if (action === 'remove-media') {
    const next = unpairTouched(items, [index]).filter((_, i) => i !== index);
    return { items: next, focus: Math.min(index, next.length - 1) };
  }
  const dir = action === 'move-media-up' ? -1 : 1;
  const to = index + dir;
  if (
    !Number.isInteger(index) ||
    index < 0 ||
    index >= items.length ||
    to < 0 ||
    to >= items.length
  ) {
    return null;
  }
  return {
    items: moveItem(unpairTouched(items, [index, to]), index, dir),
    focus: to,
  };
}
