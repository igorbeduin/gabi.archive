import { ARCHIVE_DESCRIPTION_MAX_LENGTH, type ArchiveItem } from '@gabi/catalog';
import { describe, expect, it } from 'vitest';
import {
  addExtraImage,
  applyDescription,
  descriptionFieldsMarkup,
  extraImagesMarkup,
  hasDescriptionTooLong,
  moveExtraImage,
  removeExtraImage,
} from '../../src/lib/archive-extras';

/** #417 — descrição PT/EN e imagens auxiliares no modal da peça do Acervo. */

function piece(extra: Partial<ArchiveItem> = {}): ArchiveItem {
  return {
    id: 'flor',
    key: 'archive/flor',
    title: 'Flor',
    date: '2026',
    width: 3,
    height: 4,
    ...extra,
  };
}

const image = (key: string) => ({
  key,
  width: 10,
  height: 10,
  ext: 'png' as const,
  formats: ['webp' as const],
});

describe('descrição da peça', () => {
  it('grava um idioma e mantém o outro; vazia nos dois, sai do documento', () => {
    const item = piece();
    applyDescription(item, 'pt', 'Uma flor.');
    expect(item.description).toBe('Uma flor.');
    applyDescription(item, 'en', 'A flower.');
    expect(item.description).toEqual({ pt: 'Uma flor.', en: 'A flower.' });
    applyDescription(item, 'en', '');
    applyDescription(item, 'pt', '');
    expect(item).not.toHaveProperty('description');
  });

  it('contador e limite vêm da constante do schema', () => {
    const markup = descriptionFieldsMarkup(piece({ description: { pt: 'abc' } }));
    expect(markup).toContain(`maxlength="${ARCHIVE_DESCRIPTION_MAX_LENGTH}"`);
    expect(markup).toContain(`aria-describedby="archive-description-count"`);
    expect(markup).toContain(
      `</textarea><span class="dialog-form__count" id="archive-description-count">3 / ${ARCHIVE_DESCRIPTION_MAX_LENGTH}</span>`
    );
    expect(
      hasDescriptionTooLong(piece({ description: 'a'.repeat(ARCHIVE_DESCRIPTION_MAX_LENGTH) }))
    ).toBe(false);
    expect(
      hasDescriptionTooLong(
        piece({ description: { pt: 'ok', en: 'a'.repeat(ARCHIVE_DESCRIPTION_MAX_LENGTH + 1) } })
      )
    ).toBe(true);
  });

  it('escapa o texto da descrição na marcação do modal', () => {
    const markup = descriptionFieldsMarkup(
      piece({ description: '</textarea><img src=x onerror=alert(1)>' })
    );
    expect(markup).not.toContain('<img src=x');
    expect(markup).toContain('&lt;/textarea&gt;');
  });
});

describe('imagens auxiliares', () => {
  it('adiciona no fim, reordena e remove; sem nenhuma, o campo sai', () => {
    const item = piece();
    addExtraImage(item, image('archive/a'));
    addExtraImage(item, image('archive/b'));
    expect(item.images?.map((i) => i.key)).toEqual(['archive/a', 'archive/b']);

    expect(moveExtraImage(item, 1, -1)).toBe(true);
    expect(item.images?.map((i) => i.key)).toEqual(['archive/b', 'archive/a']);
    expect(moveExtraImage(item, 0, -1)).toBe(false);
    expect(moveExtraImage(item, 1, 1)).toBe(false);

    expect(removeExtraImage(item, 0)).toBe(true);
    expect(item.images?.map((i) => i.key)).toEqual(['archive/a']);
    expect(removeExtraImage(item, 5)).toBe(false);
    expect(removeExtraImage(item, 0)).toBe(true);
    expect(item).not.toHaveProperty('images');
  });

  it('lista com ↑ ↓ e Remover rotulados, e as pontas desligadas', () => {
    const markup = extraImagesMarkup(
      piece({ images: [image('archive/a'), image('archive/b')] }),
      (img) => `<img alt="" src="${img.key}" />`
    );
    expect(markup).toContain('Imagens auxiliares');
    expect(markup).toContain('aria-label="Subir a auxiliar 1" disabled');
    expect(markup).toContain('aria-label="Descer a auxiliar 2" disabled');
    expect(markup).toContain('aria-label="Remover a auxiliar 2"');
    expect(markup).toContain('data-field="extra-file"');
  });
});
