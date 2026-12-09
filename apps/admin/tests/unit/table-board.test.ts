import { describe, expect, it, vi } from 'vitest';
import { SAVED_TOAST } from '../../src/lib/board-ui';
import {
  rowAfterRemoval,
  saveAndPrune,
  stepInDialog,
  uploadingMessage,
} from '../../src/lib/table-board';

// O reindex do `db.json` vai à rede; aqui ele passa (o caminho da falha é o `write` que lança).
vi.mock('../../src/lib/index-update', () => ({ reindexAfterSave: vi.fn(async () => {}) }));

/** #411 — ligação comum dos quadros em tabela + modal (Acervo e Colagens). */

describe('rowAfterRemoval', () => {
  const order = ['a', 'b', 'c'];

  it('no meio, a linha seguinte', () => {
    expect(rowAfterRemoval(order, order, 'b')).toBe('c');
  });

  it('na ponta de baixo, a anterior; na de cima, a seguinte', () => {
    expect(rowAfterRemoval(order, order, 'c')).toBe('b');
    expect(rowAfterRemoval(order, order, 'a')).toBe('b');
  });

  it('lista de um item: nenhuma', () => {
    expect(rowAfterRemoval(['a'], ['a'], 'a')).toBeNull();
  });

  it('com busca ou filtro, a próxima linha visível, não a vizinha escondida (#427)', () => {
    const all = ['a', 'b', 'c', 'd', 'e'];
    expect(rowAfterRemoval(all, ['a', 'b', 'd'], 'b')).toBe('d');
    // Na ponta das visíveis, a anterior visível.
    expect(rowAfterRemoval(all, ['a', 'c', 'd'], 'd')).toBe('c');
    // A peça apagada já tinha saído do filtro: parte da posição dela no catálogo.
    expect(rowAfterRemoval(all, ['a', 'e'], 'c')).toBe('e');
    expect(rowAfterRemoval(all, ['c'], 'c')).toBeNull();
  });
});

describe('stepInDialog', () => {
  const order = ['a', 'b', 'c', 'd'];

  it('anda para o vizinho visível sem aviso', () => {
    const toast = vi.fn();
    expect(stepInDialog(order, ['a', 'c', 'd'], 'a', 1, 'peça', toast)).toBe('c');
    expect(stepInDialog(order, ['a', 'c', 'd'], 'c', -1, 'peça', toast)).toBe('a');
    expect(toast).not.toHaveBeenCalled();
  });

  it('na ponta, avisa e devolve null', () => {
    const toast = vi.fn();
    expect(stepInDialog(order, order, 'a', -1, 'peça', toast)).toBeNull();
    expect(toast).toHaveBeenLastCalledWith('Esta é a primeira peça da lista.', 'success');
    expect(stepInDialog(order, order, 'd', 1, 'peça', toast)).toBeNull();
    expect(toast).toHaveBeenLastCalledWith('Esta é a última peça da lista.', 'success');
  });

  it('o aviso de ponta diz o que o quadro lista: projeto e faixa (#464)', () => {
    const toast = vi.fn();
    stepInDialog(order, order, 'a', -1, 'projeto', toast);
    expect(toast).toHaveBeenLastCalledWith('Este é o primeiro projeto da lista.', 'success');
    stepInDialog(order, order, 'd', 1, 'projeto', toast);
    expect(toast).toHaveBeenLastCalledWith('Este é o último projeto da lista.', 'success');
    stepInDialog(order, order, 'a', -1, 'faixa', toast);
    expect(toast).toHaveBeenLastCalledWith('Esta é a primeira faixa da lista.', 'success');
    stepInDialog(order, order, 'd', 1, 'faixa', toast);
    expect(toast).toHaveBeenLastCalledWith('Esta é a última faixa da lista.', 'success');
  });
});

/** #403 — o toast do save diz o estado: `success` só quando tudo entrou, `error` no resto. */
describe('saveAndPrune: estado do toast', () => {
  it('save completo: sucesso', async () => {
    const toast = vi.fn();
    const retry = await saveAndPrune(
      { a: 1 },
      async () => {},
      async () => [],
      toast
    );
    expect(retry).toBe('none');
    expect(toast).toHaveBeenCalledExactlyOnceWith(SAVED_TOAST, 'success', undefined);
  });

  it('arquivos antigos que ficaram no bucket: erro, com tempo maior para ler', async () => {
    const toast = vi.fn();
    const retry = await saveAndPrune(
      { a: 1 },
      async () => {},
      async () => ['archive/velha'],
      toast
    );
    expect(retry).toBe('retry');
    expect(toast).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('archive/velha'),
      'error',
      10000
    );
  });

  it('o PUT falhou: erro, com o motivo', async () => {
    const toast = vi.fn();
    const retry = await saveAndPrune(
      { a: 1 },
      async () => {
        throw new Error('O catálogo mudou em outra aba.');
      },
      async () => [],
      toast
    );
    expect(retry).toBeNull();
    expect(toast).toHaveBeenCalledExactlyOnceWith('O catálogo mudou em outra aba.', 'error');
  });
});

describe('uploadingMessage (#794)', () => {
  it('um arquivo: o nome dele; vários: a quantidade', () => {
    expect(uploadingMessage([{ name: 'faixa.mp3' }])).toBe('Enviando faixa.mp3…');
    expect(uploadingMessage([{ name: 'a.mp3' }, { name: 'b.mp3' }])).toBe('Enviando 2 arquivos…');
  });
});
