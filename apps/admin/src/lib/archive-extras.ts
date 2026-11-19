import {
  ARCHIVE_DESCRIPTION_MAX_LENGTH,
  type ArchiveImage,
  type ArchiveItem,
  type Locale,
  setLocalized,
} from '@gabi/catalog';
import { EN_FALLBACK_HINT, escapeHtml, moveItem, storedText } from './board-ui';

/**
 * Ficha da peça do Acervo (#417): a descrição PT/EN, com contador e o limite do schema, e a
 * lista das imagens auxiliares (enviar, ↑ ↓, remover). Só o estado e a marcação: o quadro
 * (`archive-board.ts`) liga os eventos e faz o upload.
 */

export const DESCRIPTION_FIELDS = { description: 'pt', 'description-en': 'en' } as const;
export type DescriptionField = keyof typeof DESCRIPTION_FIELDS;

export function isDescriptionField(name: string | undefined): name is DescriptionField {
  return name === 'description' || name === 'description-en';
}

/** Contador ao lado do campo: "N / limite". */
export function descriptionCountLabel(length: number): string {
  return `${length} / ${ARCHIVE_DESCRIPTION_MAX_LENGTH}`;
}

export function isDescriptionTooLong(value: string): boolean {
  return value.length > ARCHIVE_DESCRIPTION_MAX_LENGTH;
}

/**
 * Grava um idioma e mantém o outro (ADR 013). Sem texto em nenhum dos dois, o campo sai do
 * documento: apagar o que se digitou volta a "sem alterações".
 */
export function applyDescription(item: ArchiveItem, locale: Locale, value: string): void {
  const next = setLocalized(item.description ?? '', locale, value);
  const empty = typeof next === 'string' ? next === '' : !next.pt && !next.en;
  if (empty) {
    delete item.description;
  } else {
    item.description = next;
  }
}

export function descriptionFieldsMarkup(item: ArchiveItem): string {
  const area = (field: DescriptionField) => {
    const locale = DESCRIPTION_FIELDS[field];
    const value = item.description === undefined ? '' : storedText(item.description, locale);
    const countId = `archive-${field}-count`;
    const placeholder = locale === 'en' ? ` placeholder="${EN_FALLBACK_HINT}"` : '';
    const invalid = isDescriptionTooLong(value) ? ' aria-invalid="true"' : '';
    return `<label class="dialog-form__label"><span>Descrição <span class="dialog-form__locale">${locale.toUpperCase()}</span></span>
          <textarea rows="4" data-field="${field}" maxlength="${ARCHIVE_DESCRIPTION_MAX_LENGTH}" aria-describedby="${countId}"${placeholder}${invalid}>${escapeHtml(value)}</textarea>
          <span class="dialog-form__count" id="${countId}" data-description-count="${field}">${descriptionCountLabel(value.length)}</span>
        </label>`;
  };
  return `<div class="dialog-form__locales">
        ${area('description')}
        ${area('description-en')}
      </div>`;
}

/** Atualiza contador e estado inválido do campo que acabou de mudar, sem redesenhar a ficha. */
export function syncDescriptionCount(field: HTMLTextAreaElement): void {
  const count = field.closest('label')?.querySelector('[data-description-count]');
  if (count) {
    count.textContent = descriptionCountLabel(field.value.length);
  }
  if (isDescriptionTooLong(field.value)) {
    field.setAttribute('aria-invalid', 'true');
  } else {
    field.removeAttribute('aria-invalid');
  }
}

/** A peça tem alguma descrição acima do limite: o save não pode seguir. */
export function hasDescriptionTooLong(item: ArchiveItem): boolean {
  const value = item.description;
  if (value === undefined) {
    return false;
  }
  return typeof value === 'string'
    ? isDescriptionTooLong(value)
    : isDescriptionTooLong(value.pt) || isDescriptionTooLong(value.en ?? '');
}

/** Move a auxiliar `index` uma posição (`-1` sobe, `1` desce); nas pontas, nada muda. */
export function moveExtraImage(item: ArchiveItem, index: number, dir: -1 | 1): boolean {
  const images = item.images ?? [];
  const next = moveItem(images, index, dir);
  if (next === images) {
    return false;
  }
  item.images = next;
  return true;
}

/** Tira a auxiliar `index`; sem nenhuma, o campo sai do documento. */
export function removeExtraImage(item: ArchiveItem, index: number): boolean {
  const images = item.images ?? [];
  if (index < 0 || index >= images.length) {
    return false;
  }
  const next = images.filter((_, position) => position !== index);
  if (next.length) {
    item.images = next;
  } else {
    delete item.images;
  }
  return true;
}

export function addExtraImage(item: ArchiveItem, image: ArchiveImage): void {
  item.images = [...(item.images ?? []), image];
}

/**
 * Lista "Imagens auxiliares" da ficha. `preview` desenha a miniatura de cada uma (a mesma do
 * arquivo principal, com só os derivados que existem). `preview` devolve markup confiável,
 * montado pelo quadro com o texto já escapado.
 */
export function extraImagesMarkup(
  item: ArchiveItem,
  preview: (image: ArchiveImage) => string
): string {
  const images = item.images ?? [];
  const rows = images
    .map((image, index) => {
      const n = index + 1;
      return `<li class="archive-extras__item" data-extra-image="${index}">
          <span class="archive-extras__thumb">${preview(image)}</span>
          <span class="archive-extras__name">Auxiliar ${n}</span>
          <button type="button" class="board__btn" data-action="extra-up" data-index="${index}" aria-label="Subir a auxiliar ${n}"${index === 0 ? ' disabled' : ''}>↑</button>
          <button type="button" class="board__btn" data-action="extra-down" data-index="${index}" aria-label="Descer a auxiliar ${n}"${index === images.length - 1 ? ' disabled' : ''}>↓</button>
          <button type="button" class="board__btn board__btn--danger" data-action="extra-remove" data-index="${index}" aria-label="Remover a auxiliar ${n}">Remover</button>
        </li>`;
    })
    .join('');
  return `<fieldset class="archive-extras" data-extra-images>
        <legend>Imagens auxiliares</legend>
        <p class="dialog-form__hint">Aparecem no site abaixo da imagem principal, nesta ordem.</p>
        ${rows ? `<ol class="archive-extras__list">${rows}</ol>` : '<p class="dialog-form__hint">Nenhuma imagem auxiliar.</p>'}
        <label class="dialog-form__label">Adicionar imagem auxiliar
          <input type="file" accept="image/jpeg,image/png,image/webp,image/avif" data-field="extra-file" />
        </label>
      </fieldset>`;
}
