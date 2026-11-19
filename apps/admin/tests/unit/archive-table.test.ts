import { type ArchiveItem, type ArchiveManifest, setLocalized } from '@gabi/catalog';
import { describe, expect, it } from 'vitest';
import {
  archiveFilterCounts,
  bulkDeleteMessage,
  deletePiecesLabel,
  matchesArchiveFilter,
  selectedLabel,
} from '../../src/lib/archive-table';
import {
  countListChanges,
  neighborId,
  positionLabel,
  saveLabel,
  unsavedLabel,
} from '../../src/lib/data-table';

/** #379 — filtros do que falta, contagem de alterações e navegação do modal do Acervo. */

function piece(id: string, extra: Partial<ArchiveItem> = {}): ArchiveItem {
  return {
    id,
    key: `archive/${id}`,
    title: id,
    date: '2024',
    width: 3,
    height: 4,
    ...extra,
  };
}

function manifestOf(items: ArchiveItem[]): ArchiveManifest {
  return {
    version: 1,
    catalog: 'archive',
    order: items.map((item) => item.id),
    items: Object.fromEntries(items.map((item) => [item.id, item])),
  } as ArchiveManifest;
}

describe('filtros do Acervo', () => {
  const complete = piece('completa', { client: 'Aleste', title: { pt: 'Cartaz', en: 'Poster' } });
  const noDate = piece('sem-data', { date: '  ', client: 'Aleste', title: { pt: 'X', en: 'X' } });
  const noClient = piece('sem-cliente', { client: '', title: { pt: 'Y', en: 'Y' } });
  const noEn = piece('sem-ingles', { client: 'Aleste', title: { pt: 'Z', en: '' } });
  const legacy = piece('antiga', { date: '', title: 'Só PT' });

  it('cada filtro pega só o que falta', () => {
    expect(matchesArchiveFilter(complete, 'all')).toBe(true);
    for (const filter of ['no-date', 'no-client', 'no-en'] as const) {
      expect(matchesArchiveFilter(complete, filter)).toBe(false);
    }
    expect(matchesArchiveFilter(noDate, 'no-date')).toBe(true);
    expect(matchesArchiveFilter(noClient, 'no-client')).toBe(true);
    expect(matchesArchiveFilter(noEn, 'no-en')).toBe(true);
    // Título só em PT (formato antigo) e sem cliente: falta o inglês e o cliente.
    expect(matchesArchiveFilter(legacy, 'no-en')).toBe(true);
    expect(matchesArchiveFilter(legacy, 'no-client')).toBe(true);
  });

  it('as contagens vêm do catálogo inteiro', () => {
    const counts = archiveFilterCounts(manifestOf([complete, noDate, noClient, noEn, legacy]));
    expect(counts).toEqual({ all: 5, 'no-date': 2, 'no-client': 2, 'no-en': 2 });
  });
});

describe('alterações não salvas', () => {
  const base = manifestOf([piece('a'), piece('b'), piece('c')]);

  it('nada mudou: zero', () => {
    expect(countListChanges(base, structuredClone(base))).toBe(0);
  });

  it('cada peça editada, nova ou apagada conta uma; a ordem conta uma', () => {
    const current = structuredClone(base);
    (current.items.a as ArchiveItem).date = '2025';
    current.items.d = piece('d');
    delete current.items.c;
    current.order = ['d', 'b', 'a'];
    // a editada, d nova, c apagada, e b antes de a.
    expect(countListChanges(base, current)).toBe(4);
  });

  it('desfazer a edição volta a zero', () => {
    const current = structuredClone(base);
    current.order = ['b', 'a', 'c'];
    expect(countListChanges(base, current)).toBe(1);
    current.order = ['a', 'b', 'c'];
    expect(countListChanges(base, current)).toBe(0);
  });

  it('digitar e apagar o EN de um título no formato antigo volta a zero (#427)', () => {
    const current = structuredClone(base);
    const item = current.items.a as ArchiveItem;
    item.title = setLocalized(item.title, 'en', 'A');
    expect(countListChanges(base, current)).toBe(1);
    item.title = setLocalized(item.title, 'en', '');
    expect(item.title).toEqual({ pt: 'a' });
    expect(countListChanges(base, current)).toBe(0);
  });

  it('título bilíngue que perde o EN continua contando (#427)', () => {
    const bilingual = manifestOf([piece('a', { title: { pt: 'a', en: 'A' } })]);
    const current = structuredClone(bilingual);
    const item = current.items.a as ArchiveItem;
    item.title = setLocalized(item.title, 'en', '');
    expect(countListChanges(bilingual, current)).toBe(1);
  });

  it('rótulos no singular e no plural', () => {
    expect(saveLabel(0)).toBe('Salvar');
    expect(saveLabel(1)).toBe('Salvar 1 alteração');
    expect(saveLabel(2)).toBe('Salvar 2 alterações');
    expect(unsavedLabel(1)).toBe('1 alteração não salva');
    expect(unsavedLabel(3)).toBe('3 alterações não salvas');
    expect(selectedLabel(1)).toBe('1 selecionada');
    expect(selectedLabel(2)).toBe('2 selecionadas');
    expect(deletePiecesLabel(1)).toBe('Apagar 1 peça');
    expect(deletePiecesLabel(4)).toBe('Apagar 4 peças');
  });
});

describe('confirmação de "Apagar N peças" (#427)', () => {
  it('com uma peça só, escondida, fala dela no singular', () => {
    expect(bulkDeleteMessage(['A'], 1)).toBe(
      'Apagar 1 peça?\n\nA\n\nEla está escondida pela busca ou pelo filtro.'
    );
  });

  it('sem marcadas escondidas, só os nomes', () => {
    expect(bulkDeleteMessage(['A', 'B'], 0)).toBe('Apagar 2 peças?\n\nA\nB');
  });

  it('diz quantas das marcadas a busca ou o filtro escondem', () => {
    expect(bulkDeleteMessage(['A', 'B'], 1)).toBe(
      'Apagar 2 peças?\n\nA\nB\n\n1 delas está escondida pela busca ou pelo filtro.'
    );
    const titles = Array.from({ length: 10 }, (_, i) => `P${i}`);
    expect(bulkDeleteMessage(titles, 3)).toMatch(
      /\nP7\n… e mais 2\n\n3 delas estão escondidas pela busca ou pelo filtro\.$/
    );
  });
});

describe('modal: posição e Anterior/Próxima', () => {
  const order = ['a', 'b', 'c', 'd', 'e'];

  it('posição na ordem do catálogo', () => {
    expect(positionLabel(order, 'a')).toBe('Posição 1 de 5');
    expect(positionLabel(order, 'd')).toBe('Posição 4 de 5');
  });

  it('anda só entre as visíveis', () => {
    const visible = new Set(['a', 'c', 'e']);
    expect(neighborId(order, visible, 'a', 1)).toBe('c');
    expect(neighborId(order, visible, 'c', -1)).toBe('a');
    expect(neighborId(order, visible, 'e', 1)).toBeNull();
    expect(neighborId(order, visible, 'a', -1)).toBeNull();
  });

  it('a peça aberta que saiu do filtro anda a partir da posição dela', () => {
    const visible = new Set(['a', 'e']);
    expect(neighborId(order, visible, 'c', 1)).toBe('e');
    expect(neighborId(order, visible, 'c', -1)).toBe('a');
    expect(neighborId(order, visible, 'fora', 1)).toBeNull();
  });
});
