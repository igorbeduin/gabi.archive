// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readStoredCaseDeletes, updateStoredCaseDeletes } from '../../src/lib/case-delete-store';

/** #590 — a fila de deletes guardada no navegador: o que vem de lá é dado não confiável. */
const KEY = 'gabi-admin:case-deletes:branding';
const ok = { slug: 'langart', id: 'langart', held: false, version: 'abc123' };

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe('readStoredCaseDeletes', () => {
  it('lê uma entrada válida', () => {
    localStorage.setItem(KEY, JSON.stringify([ok, { ...ok, slug: 'velho', id: null }]));
    expect(readStoredCaseDeletes('branding')).toEqual([ok, { ...ok, slug: 'velho', id: null }]);
  });

  it('JSON quebrado ou que não é lista vira lista vazia', () => {
    localStorage.setItem(KEY, '{quebrado');
    expect(readStoredCaseDeletes('branding')).toEqual([]);
    localStorage.setItem(KEY, JSON.stringify({ slug: 'langart' }));
    expect(readStoredCaseDeletes('branding')).toEqual([]);
  });

  it('descarta slug fora do padrão, id perigoso, versão ausente e campos de tipo errado', () => {
    localStorage.setItem(
      KEY,
      JSON.stringify([
        { ...ok, slug: '../db' },
        { ...ok, slug: 'showcase/x' },
        { ...ok, id: '__proto__' },
        { ...ok, id: 'constructor' },
        { ...ok, id: '' },
        { slug: 'sem-versao', id: null, held: false },
        { ...ok, version: 5 },
        { ...ok, held: 'sim' },
        null,
        ok,
      ])
    );
    expect(readStoredCaseDeletes('branding')).toEqual([ok]);
  });

  it('localStorage que lança erro: lista vazia, sem quebrar o quadro', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('bloqueado', 'SecurityError');
    });
    expect(readStoredCaseDeletes('branding')).toEqual([]);
  });
});

describe('updateStoredCaseDeletes', () => {
  it('põe e tira só os próprios slugs, sem regravar os da outra aba', () => {
    updateStoredCaseDeletes('branding', [ok]);
    updateStoredCaseDeletes('branding', [{ ...ok, slug: 'outro' }]);
    updateStoredCaseDeletes('branding', [], ['langart']);
    expect(readStoredCaseDeletes('branding').map((entry) => entry.slug)).toEqual(['outro']);
    updateStoredCaseDeletes('branding', [], ['outro']);
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it('setItem que lança erro (cota cheia): não propaga', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('cheio', 'QuotaExceededError');
    });
    expect(() => updateStoredCaseDeletes('branding', [ok])).not.toThrow();
  });
});
