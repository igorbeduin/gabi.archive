import { describe, expect, it, vi } from 'vitest';
import { rowAfterRemoval, stepInDialog } from '../../src/lib/table-board';

/** #411 — ligação comum dos quadros em tabela + modal (Acervo e Colagens). */

describe('rowAfterRemoval', () => {
  const order = ['a', 'b', 'c'];

  it('no meio, a linha seguinte', () => {
    expect(rowAfterRemoval(order, 'b')).toBe('c');
  });

  it('na ponta de baixo, a anterior; na de cima, a seguinte', () => {
    expect(rowAfterRemoval(order, 'c')).toBe('b');
    expect(rowAfterRemoval(order, 'a')).toBe('b');
  });

  it('lista de um item: nenhuma', () => {
    expect(rowAfterRemoval(['a'], 'a')).toBeNull();
  });
});

describe('stepInDialog', () => {
  const order = ['a', 'b', 'c', 'd'];

  it('anda para o vizinho visível sem aviso', () => {
    const toast = vi.fn();
    expect(stepInDialog(order, ['a', 'c', 'd'], 'a', 1, toast)).toBe('c');
    expect(stepInDialog(order, ['a', 'c', 'd'], 'c', -1, toast)).toBe('a');
    expect(toast).not.toHaveBeenCalled();
  });

  it('na ponta, avisa e devolve null', () => {
    const toast = vi.fn();
    expect(stepInDialog(order, order, 'a', -1, toast)).toBeNull();
    expect(toast).toHaveBeenLastCalledWith('Esta é a primeira peça da lista.');
    expect(stepInDialog(order, order, 'd', 1, toast)).toBeNull();
    expect(toast).toHaveBeenLastCalledWith('Esta é a última peça da lista.');
  });
});
