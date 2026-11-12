import {
  resolveMediaImageUrl,
  type ShowcaseItem,
  type ShowcaseMediaItem,
  type ShowcaseTextItem,
  setLocalized,
} from '@gabi/catalog';
import { EN_FALLBACK_HINT, escapeHtml, storedText } from './board-ui';

/**
 * Linhas da lista de mídias e blocos de texto do inspector do case (#348, ADR 017). A ordem da
 * lista é a ordem da página; cada linha sobe, desce e sai junto com as outras.
 */

/** Campos de um bloco de texto no inspector: título e texto, PT e EN. */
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

function orderButtons(index: number, last: number): string {
  return `<div class="inspector__media-order">
            <button type="button" data-action="move-media-up" data-index="${index}" aria-label="Mover para cima"${index === 0 ? ' disabled' : ''}>↑</button>
            <button type="button" data-action="move-media-down" data-index="${index}" aria-label="Mover para baixo"${index === last ? ' disabled' : ''}>↓</button>
          </div>`;
}

function localeInput(
  field: string,
  index: number,
  value: string,
  label: string,
  en: boolean,
  hint = en ? EN_FALLBACK_HINT : ''
) {
  const placeholder = hint ? ` placeholder="${hint}"` : '';
  return `<label><span class="inspector__locale">${en ? 'EN' : 'PT'}</span>
              <input type="text" data-field="${field}" data-index="${index}" value="${escapeHtml(value)}"${placeholder} aria-label="${label}" />
            </label>`;
}

function localeTextarea(field: string, index: number, value: string, label: string, en: boolean) {
  const placeholder = en ? ` placeholder="${EN_FALLBACK_HINT}"` : '';
  return `<label><span class="inspector__locale">${en ? 'EN' : 'PT'}</span>
              <textarea rows="5" data-field="${field}" data-index="${index}"${placeholder} aria-label="${label}">${escapeHtml(value)}</textarea>
            </label>`;
}

function textRow(block: ShowcaseTextItem, index: number): string {
  const title = block.title ?? '';
  return `<span class="inspector__media-kind">texto</span>
          <div class="inspector__media-alts">
            ${localeInput('text-title', index, storedText(title, 'pt'), 'Título do bloco (PT)', false, 'Título (opcional)')}
            ${localeInput('text-title-en', index, storedText(title, 'en'), 'Título do bloco (EN)', true)}
            ${localeTextarea('text-body', index, storedText(block.text, 'pt'), 'Texto do bloco (PT)', false)}
            ${localeTextarea('text-body-en', index, storedText(block.text, 'en'), 'Texto do bloco (EN)', true)}
          </div>`;
}

/** O alt da miniatura é o título do projeto (#384): as mídias não têm alt nem título próprio. */
function mediaThumb(media: ShowcaseMediaItem, projectTitle: string): string {
  if (media.type === 'video') {
    return '<span class="inspector__media-kind">vídeo</span>';
  }
  let thumb = media.src;
  try {
    thumb = resolveMediaImageUrl(media.src);
  } catch {
    // Chave fora do padrão: mostra a própria chave.
  }
  return `<img src="${escapeHtml(thumb)}" alt="${escapeHtml(projectTitle)}" />`;
}

function mediaRow(media: ShowcaseMediaItem, projectTitle: string): string {
  const fileName = media.src.split('/').pop() || media.src;
  return `${mediaThumb(media, projectTitle)}
          <div class="inspector__media-alts">
            <span class="inspector__hint">${escapeHtml(fileName)}</span>
          </div>`;
}

/** As linhas `<li>` do inspector, uma por item do case, na ordem da página. */
export function showcaseItemRows(items: ShowcaseItem[], projectTitle: string): string {
  const last = items.length - 1;
  return items
    .map((item, index) => {
      const isText = item.type === 'text';
      const body = isText ? textRow(item, index) : mediaRow(item, projectTitle);
      return `<li class="inspector__media${isText ? ' inspector__media--text' : ''}" data-media-index="${index}"${isText ? ' data-media-text' : ''}>
          ${body}
          ${orderButtons(index, last)}
          <button type="button" data-action="remove-media" data-index="${index}">Remover</button>
        </li>`;
    })
    .join('');
}
