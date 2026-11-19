import type { ColagensItem } from '@gabi/catalog';
import { describe, expect, it } from 'vitest';
import {
  COLAGENS_COLUMNS,
  colagensDialogMarkup,
  colagensRowMarkup,
  STAGE_POSITION_HINT,
} from '../../src/lib/colagens-board';
import { dataTableMarkup } from '../../src/lib/data-table';
import { expectNoRawHostile, HOSTILE, HOSTILE_ESCAPED } from './hostile-html';

/** #411 — Colagens em tabela com edição em modal, no padrão do Acervo (#379). */

function piece(id: string, extra: Partial<ColagensItem> = {}): ColagensItem {
  return { id, key: `colagens/${id}`, title: id, width: 1208, height: 1400, ext: 'jpg', ...extra };
}

const pending = piece('nova', {
  key: 'colagens/pending.jpg',
  title: 'Nova peça',
  width: 1,
  height: 1,
});

describe('tabela das Colagens', () => {
  it('só as colunas Nº (à direita, tabular) e Peça', () => {
    const html = dataTableMarkup({
      caption: 'c',
      columns: COLAGENS_COLUMNS,
      rows: '',
      emptyLabel: '',
    });
    expect(html).toContain('<th scope="col" class="data-table__num">Nº</th>');
    expect(html).toContain('<th scope="col">Peça</th>');
    expect(html.match(/<th /g)).toHaveLength(2);
  });

  it('a linha traz a posição, a miniatura inteira (contain), o título e o id', () => {
    const html = colagensRowMarkup(piece('flor', { title: 'Flor suave' }), 3, false);
    expect(html).toContain('<td class="data-table__num">3</td>');
    expect(html).toContain('data-table__thumb data-table__thumb--contain');
    expect(html).toMatch(/<img src="[^"]*colagens\/flor\.jpg" alt="Flor suave"/);
    expect(html).toContain('<span data-item-title>Flor suave</span>');
    expect(html).toContain('<span class="data-table__id">flor</span>');
    expect(html).toContain('data-action="select" data-id="flor"');
    expect(html).not.toContain('is-selected');
    expect(colagensRowMarkup(piece('flor'), 1, true)).toContain('data-table__row is-selected');
  });

  it('peça sem arquivo: "Sem arquivo" no lugar da miniatura', () => {
    const html = colagensRowMarkup(pending, 1, false);
    expect(html).not.toContain('<img');
    expect(html).toContain('Sem arquivo');
  });

  it('escapa título e id (vêm do banco)', () => {
    const html = colagensRowMarkup(piece('x', { title: '<img src=x onerror=alert(1)>' }), 1, false);
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
  });

  it('id e título hostis saem escapados uma vez só, na linha e na célula da peça (#458)', () => {
    const html = colagensRowMarkup(piece(HOSTILE, { title: HOSTILE }), 1, false);
    expectNoRawHostile(html);
    expect(html).toContain(`data-item="${HOSTILE_ESCAPED}"`);
    expect(html).toContain(`data-id="${HOSTILE_ESCAPED}"`);
    expect(html).toContain(`alt="${HOSTILE_ESCAPED}"`);
    expect(html).toContain(`<span data-item-title>${HOSTILE_ESCAPED}</span>`);
    expect(html).toContain(`<span class="data-table__id">${HOSTILE_ESCAPED}</span>`);
  });
});

describe('modal da peça das Colagens', () => {
  const order = ['a', 'flor', 'c'];

  it('no alto, Posição N de M, ↑ ↓ e Apagar; embaixo, Anterior, Próxima e Concluir', () => {
    const html = colagensDialogMarkup(piece('flor'), order);
    expect(html).toContain('id="colagens-dialog-title"');
    expect(html).toContain('<span data-position>Posição 2 de 3</span>');
    for (const action of ['move-up', 'move-down', 'delete', 'prev', 'next']) {
      expect(html).toContain(`data-action="${action}"`);
    }
    expect(html).toMatch(/data-dialog-close>Concluir</);
  });

  it('só arquivo e título, com a dica do palco; nada de escala, giro, camada ou alt', () => {
    const html = colagensDialogMarkup(piece('flor'), order);
    expect(html).toContain('data-field="title"');
    expect(html).toContain('data-field="file"');
    expect(html).toContain(STAGE_POSITION_HINT);
    expect(STAGE_POSITION_HINT).toBe(
      'A posição no palco se ajusta arrastando na página /colagens.'
    );
    for (const field of ['z', 'rotation', 'scale', 'alt', 'background']) {
      expect(html).not.toContain(`data-field="${field}"`);
    }
  });

  it('"Trocar arquivo" com arquivo; "Enviar arquivo" na peça sem arquivo', () => {
    expect(colagensDialogMarkup(piece('flor'), order)).toContain('Trocar arquivo');
    const html = colagensDialogMarkup(pending, ['nova']);
    expect(html).toContain('Enviar arquivo');
    expect(html).not.toContain('Trocar arquivo');
    expect(html).toContain('Envie o arquivo');
  });
});

describe('modal das Colagens com texto hostil (#458)', () => {
  it('id, chave e título saem escapados no título, na prévia, no campo e no id', () => {
    const html = colagensDialogMarkup(
      piece(HOSTILE, { key: `colagens/${HOSTILE}`, title: HOSTILE }),
      [HOSTILE]
    );
    expectNoRawHostile(html);
    expect(html).toContain(`data-dialog-title>${HOSTILE_ESCAPED}</h2>`);
    expect(html).toContain(`colagens/${HOSTILE_ESCAPED}.jpg" alt="${HOSTILE_ESCAPED}"`);
    expect(html).toContain(`data-field="title" value="${HOSTILE_ESCAPED}"`);
    expect(html).toContain(`id: <code>${HOSTILE_ESCAPED}</code>`);
  });
});
