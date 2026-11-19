import type { ArchiveItem } from '@gabi/catalog';
import { describe, expect, it } from 'vitest';
import { archiveDialogMarkup, archiveRowMarkup } from '../../src/lib/archive-board';
import { expectNoRawHostile, HOSTILE, HOSTILE_ESCAPED } from './hostile-html';

/** #458 — o texto do banco sai escapado na tabela e no modal do Acervo (invariante 5). */

function hostilePiece(): ArchiveItem {
  return {
    id: HOSTILE,
    key: `archive/${HOSTILE}`,
    title: { pt: HOSTILE, en: HOSTILE },
    date: HOSTILE,
    client: HOSTILE,
    description: { pt: HOSTILE, en: HOSTILE },
    width: 3,
    height: 4,
    images: [{ key: `archive/${HOSTILE}-2`, width: 10, height: 10, ext: 'png' }],
  };
}

describe('tabela do Acervo com texto hostil', () => {
  it('id, título, data e cliente saem escapados uma vez só, na linha e na célula da peça', () => {
    const html = archiveRowMarkup(hostilePiece(), 1, false, false);
    expectNoRawHostile(html);
    expect(html).toContain(`data-item="${HOSTILE_ESCAPED}"`);
    expect(html).toContain(`aria-label="Selecionar ${HOSTILE_ESCAPED}"`);
    expect(html).toContain(`data-action="select" data-id="${HOSTILE_ESCAPED}"`);
    expect(html).toContain(`<span data-item-title>${HOSTILE_ESCAPED}</span>`);
    expect(html).toContain(`<span class="data-table__id">${HOSTILE_ESCAPED}</span>`);
    expect(html).toContain(`<td>${HOSTILE_ESCAPED}</td><td>${HOSTILE_ESCAPED}</td></tr>`);
  });
});

describe('modal do Acervo com texto hostil', () => {
  it('título, arquivo, campos, descrição, imagens auxiliares e id saem escapados', () => {
    const html = archiveDialogMarkup(hostilePiece(), [HOSTILE]);
    expectNoRawHostile(html);
    expect(html).toContain(`data-dialog-title>${HOSTILE_ESCAPED}</h2>`);
    expect(html).toContain(`alt="${HOSTILE_ESCAPED}"`);
    // O nome do arquivo é o que vem depois da última `/` da chave (a do `</textarea>`).
    expect(html).toContain('<code data-file-name>textarea&gt;&lt;script&gt;&amp;.jpg</code>');
    for (const field of ['title', 'title-en', 'date', 'client']) {
      expect(html).toContain(`data-field="${field}" value="${HOSTILE_ESCAPED}"`);
    }
    expect(html).toContain(`>${HOSTILE_ESCAPED}</textarea>`);
    expect(html).toContain(`archive/${HOSTILE_ESCAPED}-2.png"`);
    expect(html).toContain(`id: <code>${HOSTILE_ESCAPED}</code>`);
  });
});
