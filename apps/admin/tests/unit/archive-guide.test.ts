import type { ArchiveItem, ArchiveManifest } from '@gabi/catalog';
import { describe, expect, it } from 'vitest';
import {
  completedSteps,
  type GuideRun,
  type GuideSnapshot,
  type GuideTaskId,
  guideSuggestions,
  guideTask,
  reopenOffer,
  startGuide,
  trackPiece,
} from '../../src/lib/archive-guide';
import { countArchiveChanges } from '../../src/lib/archive-table';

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
]);

/** Quadro simulado: edita o manifesto, abre/fecha peças e salva, como o `archive-board.ts`. */
class Board {
  manifest = structuredClone(LOADED);
  baseline = structuredClone(LOADED);
  selectedId: string | null = null;
  run: GuideRun;

  constructor(task: GuideTaskId) {
    this.run = startGuide(task, this.manifest);
  }

  snap(): GuideSnapshot {
    return {
      manifest: this.manifest,
      baseline: this.baseline,
      selectedId: this.selectedId,
      changes: countArchiveChanges(this.baseline, this.manifest),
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

  edit(id: string, change: Partial<ArchiveItem>) {
    this.manifest.items[id] = { ...(this.manifest.items[id] as ArchiveItem), ...change };
  }

  save() {
    this.baseline = structuredClone(this.manifest);
  }
}

describe('Guias do Acervo (#380)', () => {
  it('Subir uma peça nova: Nova peça → arquivo → título → ano → salvar', () => {
    const board = new Board('new-piece');
    expect(board.step()).toBe(0);

    board.manifest.order.unshift('ph-new');
    board.manifest.items['ph-new'] = piece('ph-new', {
      key: 'archive/pending.jpg',
      title: 'Nova peça',
      date: '',
    });
    board.open('ph-new');
    expect(board.step()).toBe(1);
    expect(board.run.pieceId).toBe('ph-new');

    // O título antes do arquivo não pula o passo do arquivo: os passos são sequenciais.
    board.edit('ph-new', { title: 'Zine' });
    expect(board.step()).toBe(1);

    board.edit('ph-new', { key: 'archive/ph-new-v1' });
    expect(board.step()).toBe(3);

    board.edit('ph-new', { date: '2023' });
    expect(board.step()).toBe(4);

    board.save();
    expect(board.step()).toBe(5);
    expect(board.step()).toBe(guideTask('new-piece').steps.length);
  });

  it('peça nova: o título "Nova peça" (o padrão) não conta como escrito', () => {
    const board = new Board('new-piece');
    board.manifest.order.unshift('ph-new');
    board.manifest.items['ph-new'] = piece('ph-new', {
      key: 'archive/ph-new-v1',
      title: 'Nova peça',
    });
    expect(board.step()).toBe(2);
  });

  it('peça nova: abrir outra peça no meio oferece "Voltar para a peça nova"', () => {
    const board = new Board('new-piece');
    board.manifest.order.unshift('ph-new');
    board.manifest.items['ph-new'] = piece('ph-new', { key: 'archive/pending.jpg' });
    board.open('ph-new');
    board.step();
    expect(reopenOffer(board.run, board.snap())).toBeNull();

    board.open('a');
    expect(board.step()).toBe(1);
    expect(board.run.pieceId).toBe('ph-new');
    expect(reopenOffer(board.run, board.snap())).toEqual({
      label: 'Voltar para a peça nova',
      other: true,
    });

    board.open(null);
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

    // Com o ano escrito, abrir outra peça não troca a peça do guia.
    board.open(null);
    expect(board.step()).toBe(2);
    board.save();
    expect(board.step()).toBe(3);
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

    board.manifest.order = ['b', 'a', 'c'];
    expect(board.step()).toBe(2);

    board.save();
    expect(board.step()).toBe(3);
  });

  it('Mudar a ordem: voltar à ordem de antes não conta como mudada', () => {
    const board = new Board('reorder');
    board.open('b');
    board.manifest.order = ['b', 'a', 'c'];
    expect(board.step()).toBe(2);
    board.manifest.order = ['a', 'b', 'c'];
    expect(board.step()).toBe(1);
  });

  it('Tirar uma peça do site: clicar → Apagar peça → salvar', () => {
    const board = new Board('remove');
    expect(board.step()).toBe(0);

    board.open('c');
    expect(board.step()).toBe(1);

    delete board.manifest.items.c;
    board.manifest.order = ['a', 'b'];
    board.open(null);
    expect(board.step()).toBe(2);
    expect(board.run.pieceId).toBe('c');

    board.save();
    expect(board.step()).toBe(3);
  });

  it('o selo soma as peças sem data e sem inglês, as mesmas contagens dos filtros', () => {
    expect(guideSuggestions(LOADED)).toEqual({
      total: 1 + 2,
      byTask: { date: 1, translate: 2 },
    });
  });
});
