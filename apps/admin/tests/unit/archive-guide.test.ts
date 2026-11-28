import type { ArchiveItem, ArchiveManifest } from '@gabi/catalog';
import { describe, expect, it } from 'vitest';
import {
  completedSteps,
  currentTarget,
  type GuideRun,
  type GuideSnapshot,
  type GuideTaskId,
  guideSuggestions,
  guideTask,
  reopenOffer,
  startGuide,
  trackPiece,
} from '../../src/lib/archive-guide';
import { NEW_PIECE_TITLE } from '../../src/lib/archive-table';
import { countListChanges } from '../../src/lib/data-table';

/** #380 — máquina de passos dos Guias: estado observado do quadro → passo atual. */

function piece(id: string, extra: Partial<ArchiveItem> = {}): ArchiveItem {
  return { id, key: `archive/${id}`, title: id, date: '2024', width: 3, height: 4, ...extra };
}

function manifestOf(items: ArchiveItem[]): ArchiveManifest {
  return {
    version: 1,
    catalog: 'archive',
    order: items.map((item) => item.id),
    items: Object.fromEntries(items.map((item) => [item.id, item])),
  } as ArchiveManifest;
}

const LOADED = manifestOf([
  piece('a'),
  piece('b', { date: '' }),
  piece('c', { title: { pt: 'c', en: 'see' } }),
  piece('d', { date: '', title: { pt: 'd', en: 'dee' } }),
]);

/** A peça que o "Nova peça" do `archive-board.ts` cria: sem arquivo, título padrão e o ano de hoje. */
function newPiece(id: string): ArchiveItem {
  return piece(id, {
    key: 'archive/pending.jpg',
    title: NEW_PIECE_TITLE,
    date: String(new Date().getFullYear()),
  });
}

/** Quadro simulado: edita o manifesto, abre/fecha peças e salva, como o `archive-board.ts`. */
class Board {
  manifest = structuredClone(LOADED);
  baseline = structuredClone(LOADED);
  selectedId: string | null = null;
  /** O último save deixou o índice (ou a limpeza) por refazer (`retryPending` do quadro). */
  savePending = false;
  run: GuideRun;

  constructor(task: GuideTaskId) {
    this.run = startGuide(task, this.manifest);
  }

  snap(): GuideSnapshot {
    return {
      manifest: this.manifest,
      baseline: this.baseline,
      selectedId: this.selectedId,
      changes: countListChanges(this.baseline, this.manifest),
      savePending: this.savePending,
    };
  }

  /** Passo atual (0 = o primeiro), depois de o guia observar o quadro. */
  step(): number {
    this.run = trackPiece(this.run, this.snap());
    return completedSteps(this.run, this.snap());
  }

  open(id: string | null) {
    this.selectedId = id;
  }

  /** O "Nova peça": a peça entra no topo da lista e abre. */
  add(id: string) {
    this.manifest.order.unshift(id);
    this.manifest.items[id] = newPiece(id);
    this.open(id);
  }

  /** Controle que o anel marca, com o modal aberto quando há peça aberta. */
  target() {
    this.step();
    return currentTarget(this.run, this.snap(), this.selectedId !== null);
  }

  /** Apagar peça (sem salvar). */
  remove(id: string) {
    delete this.manifest.items[id];
    this.manifest.order = this.manifest.order.filter((other) => other !== id);
  }

  /** Começa o guia de novo a partir do quadro de agora (com alterações não salvas). */
  restart() {
    this.run = startGuide(this.run.task, this.manifest);
  }

  edit(id: string, change: Partial<ArchiveItem>) {
    this.manifest.items[id] = { ...(this.manifest.items[id] as ArchiveItem), ...change };
  }

  /** Salva; `indexFails` = o documento foi gravado, mas o reindex falhou. */
  save(indexFails = false) {
    this.baseline = structuredClone(this.manifest);
    this.savePending = indexFails;
  }
}

describe('Guias do Acervo (#380)', () => {
  it('Subir uma peça nova: Nova peça → arquivo → título → ano → salvar', () => {
    const board = new Board('new-piece');
    expect(board.step()).toBe(0);
    expect(board.target()).toBe('new');

    board.add('ph-new');
    expect(board.step()).toBe(1);
    expect(board.run.pieceId).toBe('ph-new');
    expect(board.target()).toBe('file');

    // O título antes do arquivo não pula o passo do arquivo: os passos são sequenciais.
    board.edit('ph-new', { title: 'Zine' });
    expect(board.step()).toBe(1);

    board.edit('ph-new', { key: 'archive/ph-new-v1' });
    // A peça nova já tem o ano de hoje: o passo da Data conta sozinho, direto para o Salvar.
    expect(board.step()).toBe(4);
    expect(board.target()).toBe('close');

    // Sem ano na Data, o passo da Data volta a ser o atual.
    board.edit('ph-new', { date: '' });
    expect(board.step()).toBe(3);
    board.edit('ph-new', { date: '2023' });
    expect(board.step()).toBe(4);

    board.open(null);
    expect(board.target()).toBe('save');
    board.save();
    expect(board.step()).toBe(5);
    expect(board.step()).toBe(guideTask('new-piece').steps.length);
    expect(board.target()).toBeNull();
  });

  it('peça nova: a dica de conferir a Data aparece no passo do título', () => {
    const board = new Board('new-piece');
    board.add('ph-new');
    board.edit('ph-new', { key: 'archive/ph-new-v1' });
    const step = board.step();
    expect(step).toBe(2);
    expect(guideTask('new-piece').steps[step]?.hint).toMatch(/Data.*ano de hoje/);
    // O título escrito pula a Data (o ano já está lá): a dica se repete no passo de salvar.
    board.edit('ph-new', { title: 'Zine' });
    const save = board.step();
    expect(save).toBe(4);
    expect(guideTask('new-piece').steps[save]?.hint).toMatch(/Data.*ano de hoje/);
  });

  it('peça nova: o título "Nova peça" (o padrão) não conta como escrito', () => {
    const board = new Board('new-piece');
    board.add('ph-new');
    board.edit('ph-new', { key: 'archive/ph-new-v1' });
    expect(board.step()).toBe(2);
  });

  it('peça nova: abrir outra peça no meio oferece "Voltar para a peça nova" e o anel só no Concluir', () => {
    const board = new Board('new-piece');
    board.add('ph-new');
    board.step();
    expect(reopenOffer(board.run, board.snap())).toBeNull();

    // Próxima: a peça "a" fica aberta; o anel não pode cair no arquivo, título ou Data dela.
    board.open('a');
    expect(board.step()).toBe(1);
    expect(board.run.pieceId).toBe('ph-new');
    expect(board.target()).toBe('close');
    expect(reopenOffer(board.run, board.snap())).toEqual({
      label: 'Voltar para a peça nova',
      other: true,
    });

    board.open(null);
    expect(board.target()).toBeNull();
    expect(reopenOffer(board.run, board.snap())).toEqual({
      label: 'Voltar para a peça nova',
      other: false,
    });
  });

  it('Pôr a data numa peça: só conta uma peça que estava sem data', () => {
    const board = new Board('date');
    board.open('a');
    expect(board.step()).toBe(0);

    board.open('b');
    expect(board.step()).toBe(1);

    board.edit('b', { date: 'por volta de 2019' });
    expect(board.step()).toBe(2);

    board.open(null);
    expect(board.step()).toBe(2);
    board.save();
    expect(board.step()).toBe(3);
  });

  it('Pôr a data: antes de editar, abrir outra peça sem data troca a peça do guia', () => {
    const board = new Board('date');
    board.open('b');
    board.step();
    board.open('d');
    expect(board.step()).toBe(1);
    expect(board.run.pieceId).toBe('d');
    expect(board.target()).toBe('date');
  });

  it('Pôr a data: com o ano escrito, a peça fica travada; outra aberta só marca o Concluir', () => {
    const board = new Board('date');
    board.open('b');
    board.step();
    board.edit('b', { date: '2019' });
    expect(board.step()).toBe(2);

    // Trava (`pieceLocked`): abrir outra peça sem data não troca a peça do guia, e o anel vai
    // para o Concluir (fechar e salvar), não para a Data da outra peça.
    board.open('d');
    expect(board.step()).toBe(2);
    expect(board.run.pieceId).toBe('b');
    expect(board.target()).toBe('close');
    board.save();
    expect(board.step()).toBe(3);
  });

  it('Pôr a data: uma peça fora do filtro aberta no primeiro passo marca só o Concluir', () => {
    const board = new Board('date');
    board.open('a');
    expect(board.step()).toBe(0);
    expect(board.target()).toBe('close');
    board.open(null);
    expect(board.target()).toBe('list');
  });

  it('Pôr a data: fechar a janela antes de escrever oferece "Abrir a peça de novo"', () => {
    const board = new Board('date');
    board.open('b');
    board.step();
    board.open(null);
    expect(board.step()).toBe(1);
    expect(reopenOffer(board.run, board.snap())).toEqual({
      label: 'Abrir a peça de novo',
      other: false,
    });
  });

  it('Traduzir uma peça para o inglês: abrir sem EN → Título (EN) → salvar', () => {
    const board = new Board('translate');
    board.open('c');
    expect(board.step()).toBe(0);

    board.open('a');
    expect(board.step()).toBe(1);

    board.edit('a', { title: { pt: 'a', en: 'ay' } });
    expect(board.step()).toBe(2);

    board.save();
    expect(board.step()).toBe(3);
  });

  it('Mudar a ordem no site: escolher a peça → ↑ ↓ → salvar', () => {
    const board = new Board('reorder');
    expect(board.step()).toBe(0);

    board.open('b');
    expect(board.step()).toBe(1);

    board.manifest.order = ['b', 'a', 'c', 'd'];
    expect(board.step()).toBe(2);

    board.save();
    expect(board.step()).toBe(3);
  });

  it('Mudar a ordem: voltar à ordem de antes não conta como mudada', () => {
    const board = new Board('reorder');
    board.open('b');
    board.manifest.order = ['b', 'a', 'c', 'd'];
    expect(board.step()).toBe(2);
    board.manifest.order = ['a', 'b', 'c', 'd'];
    expect(board.step()).toBe(1);
  });

  it('Tirar uma peça do site: clicar → Apagar peça → salvar', () => {
    const board = new Board('remove');
    expect(board.step()).toBe(0);

    board.open('c');
    expect(board.step()).toBe(1);

    delete board.manifest.items.c;
    board.manifest.order = ['a', 'b', 'd'];
    board.open(null);
    expect(board.step()).toBe(2);
    expect(board.run.pieceId).toBe('c');

    board.save();
    expect(board.step()).toBe(3);
  });

  it('peça nova: com uma peça aberta no passo 1, o anel vai no Concluir, não no "Nova peça"', () => {
    const board = new Board('new-piece');
    board.open('a');
    expect(board.step()).toBe(0);
    expect(board.target()).toBe('close');
    board.open(null);
    expect(board.target()).toBe('new');
  });

  it('peça nova: uma segunda "Nova peça" não troca a peça do guia, e o "Pronto." não muda mais', () => {
    const board = new Board('new-piece');
    board.add('ph-1');
    board.step();
    board.add('ph-2');
    board.step();
    expect(board.run.pieceId).toBe('ph-1');

    board.remove('ph-2');
    board.edit('ph-1', { key: 'archive/ph-1-v1', title: 'Zine' });
    board.open(null);
    board.save();
    expect(board.step()).toBe(5);

    // Depois do "Pronto.": outra peça nova, ou apagar a do guia, não reabre o guia.
    board.add('ph-3');
    expect(board.step()).toBe(5);
    expect(board.run.pieceId).toBe('ph-1');
    board.remove('ph-1');
    expect(board.step()).toBe(5);
  });

  it('Pôr a data: a peça do guia apagada no meio volta o guia ao passo 1', () => {
    const board = new Board('date');
    board.open('b');
    expect(board.step()).toBe(1);
    board.open(null);
    board.remove('b');
    expect(board.step()).toBe(0);
    expect(board.run.pieceId).toBeNull();
    // Sem peça aberta, o primeiro passo marca a lista (e o cartão volta a oferecer "Abrir uma").
    expect(board.target()).toBe('list');
    board.open('d');
    expect(board.step()).toBe(1);
  });

  it('Traduzir: a peça do guia apagada no meio volta o guia ao passo 1', () => {
    const board = new Board('translate');
    board.open('a');
    board.edit('a', { title: { pt: 'a', en: 'ay' } });
    expect(board.step()).toBe(2);
    board.open(null);
    board.remove('a');
    expect(board.step()).toBe(0);
  });

  it('Pôr a data: com o ano apagado antes do guia, só salvar de novo conta (alteração pendente)', () => {
    const board = new Board('date');
    // O R2 tem o ano de "a"; ela o apagou sem salvar e só depois abriu o guia.
    board.edit('a', { date: '' });
    board.restart();
    board.open('a');
    expect(board.step()).toBe(1);
    board.edit('a', { date: '2020' });
    // O R2 já tinha um ano, mas há alteração por salvar: o passo atual é o de salvar.
    expect(board.step()).toBe(2);
    board.save();
    expect(board.step()).toBe(3);
  });

  it('Tirar: apagar uma peça nova não salva só conta depois de salvar o resto', () => {
    const board = new Board('remove');
    board.add('ph-new');
    board.edit('a', { client: 'Cliente' });
    board.open(null);
    board.restart();
    board.open('ph-new');
    expect(board.step()).toBe(1);
    board.open(null);
    board.remove('ph-new');
    // O R2 nunca teve a peça, mas a alteração de "a" ainda está por salvar.
    expect(board.step()).toBe(2);
    board.save();
    expect(board.step()).toBe(3);
  });

  it('Mudar a ordem: apagar ou criar outra peça não conta; mover a peça do guia conta', () => {
    const board = new Board('reorder');
    board.open('c');
    expect(board.step()).toBe(1);
    board.remove('a');
    expect(board.step()).toBe(1);
    board.add('ph-new');
    board.open('c');
    expect(board.step()).toBe(1);
    board.manifest.order = ['ph-new', 'c', 'b', 'd'];
    expect(board.step()).toBe(2);
  });

  /** Cada tarefa levada até o passo de salvar, com o modal fechado. */
  const untilSave: Record<GuideTaskId, (board: Board) => void> = {
    'new-piece': (board) => {
      board.add('ph-new');
      board.edit('ph-new', { key: 'archive/ph-new-v1', title: 'Zine' });
    },
    date: (board) => {
      board.open('b');
      board.step();
      board.edit('b', { date: '2019' });
    },
    translate: (board) => {
      board.open('b');
      board.step();
      board.edit('b', { title: { pt: 'b', en: 'bee' } });
    },
    reorder: (board) => {
      board.open('b');
      board.step();
      board.manifest.order = ['b', 'a', 'c', 'd'];
    },
    remove: (board) => {
      board.open('b');
      board.step();
      board.remove('b');
    },
  };

  for (const [task, reach] of Object.entries(untilSave) as [GuideTaskId, (b: Board) => void][]) {
    it(`${task}: com o reindex falhando, o "Pronto." espera o save que refaz o índice`, () => {
      const board = new Board(task);
      reach(board);
      board.open(null);
      const last = guideTask(task).steps.length - 1;
      expect(board.step()).toBe(last);
      // O documento foi gravado (sem alterações), mas o índice não: ainda é o passo de salvar.
      board.save(true);
      expect(board.step()).toBe(last);
      board.save();
      expect(board.step()).toBe(last + 1);
    });
  }

  it('o selo conta peças com pendência; a lista, as mesmas contagens dos filtros', () => {
    // a: sem inglês · b: sem data e sem inglês (conta 1) · c: nada · d: sem data.
    expect(guideSuggestions(LOADED)).toEqual({
      total: 3,
      byTask: { date: 2, translate: 2 },
    });
  });
});
