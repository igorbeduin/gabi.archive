import type { DirectoryItem, DirectoryManifest } from '@gabi/catalog';
import { describe, expect, it } from 'vitest';
import {
  DIRECTORY_GUIDE,
  type DirectoryGuideRun,
  type DirectoryGuideSnapshot,
  NEW_PROJECT_TITLE,
} from '../../src/lib/directory-guide';

/** #381 — guia "Publicar um trabalho novo": estado observado do quadro → passo atual. */

const kit = DIRECTORY_GUIDE;

function project(id: string, extra: Partial<DirectoryItem> = {}): DirectoryItem {
  return {
    id,
    slug: id,
    title: id,
    category: 'trabalhos',
    hover: { key: `hover/${id}.jpg` },
    ...extra,
  };
}

function manifestOf(items: DirectoryItem[]): DirectoryManifest {
  return {
    version: 1,
    catalog: 'directory',
    category: 'trabalhos',
    order: items.map((item) => item.id),
    items: Object.fromEntries(items.map((item) => [item.id, item])),
  };
}

/** Quadro simulado: edita a lista, abre/fecha projetos e salva, como o `directory-board.ts`. */
class Board {
  manifest = manifestOf([project('langart'), project('zine')]);
  saved = structuredClone(this.manifest);
  selectedId: string | null = null;
  dialogOpen = false;
  savePending = false;
  otherSlugs = new Set(['marca-x']);
  pageItems: Record<string, number> = {};
  run: DirectoryGuideRun;

  constructor() {
    this.run = kit.start('new-project', this.snap());
  }

  snap(): DirectoryGuideSnapshot {
    const changes = JSON.stringify(this.manifest) === JSON.stringify(this.saved) ? 0 : 1;
    return {
      manifest: this.manifest,
      savedIds: this.saved.order,
      selectedId: this.selectedId,
      changes,
      savePending: this.savePending,
      otherSlugs: this.otherSlugs,
      pageItems: this.pageItems,
    };
  }

  /** Passo atual (0 = o primeiro), depois de o guia observar o quadro. */
  step(): number {
    this.run = kit.track(this.run, this.snap());
    return kit.completedSteps(this.run, this.snap());
  }

  target() {
    this.step();
    return kit.currentTarget(this.run, this.snap(), this.dialogOpen);
  }

  open(id: string | null) {
    this.selectedId = id;
    this.dialogOpen = id !== null;
  }

  /** O "Novo projeto": no topo, sem hover, título padrão, e já abre o modal. */
  addProject(id = 'projeto-abc') {
    const item = project(id, { title: NEW_PROJECT_TITLE, hover: { key: 'hover/pending.jpg' } });
    this.manifest = {
      ...this.manifest,
      order: [id, ...this.manifest.order],
      items: { ...this.manifest.items, [id]: item },
    };
    this.open(id);
  }

  edit(id: string, patch: Partial<DirectoryItem>) {
    Object.assign(this.manifest.items[id] as DirectoryItem, patch);
  }

  save() {
    this.saved = structuredClone(this.manifest);
  }
}

describe('Guia "Publicar um trabalho novo" (#381)', () => {
  it('uma tarefa só, com os 7 passos da issue e o 5º opcional', () => {
    expect(kit.tasks.map((task) => task.name)).toEqual(['Publicar um trabalho novo']);
    const steps = kit.tasks[0]?.steps ?? [];
    expect(steps).toHaveLength(7);
    expect(steps.map((step) => Boolean(step.optional))).toEqual([
      false,
      false,
      false,
      false,
      true,
      false,
      false,
    ]);
  });

  it('caminho inteiro: Novo, hover, título, slug, Pular, salvar, Ver no site', () => {
    const board = new Board();
    expect(board.step()).toBe(0);
    expect(board.target()).toBe('new');

    board.addProject();
    expect(board.step()).toBe(1);
    expect(board.run.pieceId).toBe('projeto-abc');
    expect(board.target()).toBe('hover');

    board.edit('projeto-abc', { hover: { key: 'hover/projeto-abc-1.jpg' } });
    expect(board.step()).toBe(2);
    expect(board.target()).toBe('title');

    // Depois do hover, o slug não acompanha o título: o slug gerado (`projeto-…`) não conta.
    board.edit('projeto-abc', { title: 'Zine novo' });
    expect(board.step()).toBe(3);
    expect(board.target()).toBe('slug');
    board.edit('projeto-abc', { slug: 'zine-novo' });
    expect(board.step()).toBe(4);
    expect(board.target()).toBe('page');

    board.run = kit.skip?.(board.run) ?? board.run;
    expect(board.step()).toBe(5);
    // Salvar fica atrás do fundo: com o modal aberto, o anel vai no Concluir.
    expect(board.target()).toBe('close');
    board.open(null);
    expect(board.target()).toBe('save');

    board.save();
    expect(board.step()).toBe(6);
    // "Ver no site" fica no modal do projeto: fechado, o cartão oferece reabri-lo.
    expect(board.target()).toBeNull();
    expect(kit.reopenOffer(board.run, board.snap())).toEqual({
      label: 'Voltar para o projeto novo',
      other: false,
    });
    board.open('projeto-abc');
    expect(board.target()).toBe('view');

    // Clicar em outro controle não conta; só o "Ver no site".
    board.run = kit.clicked?.(board.run, 'close') ?? board.run;
    expect(board.step()).toBe(6);
    board.run = kit.clicked?.(board.run, 'view') ?? board.run;
    expect(board.step()).toBe(7);
    expect(board.run.finished).toBe(true);
    expect(board.target()).toBeNull();
  });

  it('o passo opcional conta com uma mídia ou um texto da página, sem Pular', () => {
    const board = new Board();
    board.addProject();
    board.edit('projeto-abc', { hover: { key: 'hover/x.jpg' }, title: 'Zine', slug: 'zine-2' });
    expect(board.step()).toBe(4);
    board.pageItems = { 'projeto-abc': 1 };
    expect(board.step()).toBe(5);
  });

  it('o título padrão "Novo projeto" (ou vazio) não conta como escrito', () => {
    const board = new Board();
    board.addProject();
    board.edit('projeto-abc', { hover: { key: 'hover/x.jpg' } });
    expect(board.step()).toBe(2);
    board.edit('projeto-abc', { title: '   ' });
    expect(board.step()).toBe(2);
  });

  it('slug que colide com outro projeto (desta lista ou da outra) segura o passo do slug', () => {
    const board = new Board();
    board.addProject();
    board.edit('projeto-abc', { hover: { key: 'hover/x.jpg' }, title: 'Marca X', slug: 'marca-x' });
    expect(board.step()).toBe(3);
    expect(board.target()).toBe('slug');
    board.edit('projeto-abc', { slug: 'zine' });
    expect(board.step()).toBe(3);
    board.edit('projeto-abc', { slug: '' });
    expect(board.step()).toBe(3);
    board.edit('projeto-abc', { slug: 'marca-x-2' });
    expect(board.step()).toBe(4);
  });

  it('salvar com o índice falhando (ou ainda salvando) não conta como salvo', () => {
    const board = new Board();
    board.addProject();
    board.edit('projeto-abc', { hover: { key: 'hover/x.jpg' }, title: 'Zine', slug: 'zine-2' });
    board.run = kit.skip?.(board.run) ?? board.run;
    board.open(null);
    board.save();
    board.savePending = true;
    expect(board.step()).toBe(5);
    board.savePending = false;
    expect(board.step()).toBe(6);
  });

  it('alteração depois do save volta ao passo de salvar', () => {
    const board = new Board();
    board.addProject();
    board.edit('projeto-abc', { hover: { key: 'hover/x.jpg' }, title: 'Zine', slug: 'zine-2' });
    board.run = kit.skip?.(board.run) ?? board.run;
    board.save();
    expect(board.step()).toBe(6);
    board.edit('langart', { title: 'Langart 2' });
    expect(board.step()).toBe(5);
  });

  it('o projeto do guia é o primeiro novo; um segundo "Novo projeto" não troca', () => {
    const board = new Board();
    board.addProject('projeto-1');
    board.step();
    board.addProject('projeto-2');
    board.step();
    expect(board.run.pieceId).toBe('projeto-1');
    // Com o outro projeto aberto, o anel vai só no Concluir, e o cartão oferece voltar.
    expect(board.target()).toBe('close');
    expect(kit.reopenOffer(board.run, board.snap())).toEqual({
      label: 'Voltar para o projeto novo',
      other: true,
    });
  });

  it('o projeto do guia apagado no meio: volta ao passo 1, sem o Pular de antes', () => {
    const board = new Board();
    board.addProject();
    board.edit('projeto-abc', { hover: { key: 'hover/x.jpg' }, title: 'Zine', slug: 'zine-2' });
    board.run = kit.skip?.(board.run) ?? board.run;
    expect(board.step()).toBe(5);
    const { 'projeto-abc': _removed, ...items } = board.manifest.items;
    board.manifest = { ...board.manifest, order: ['langart', 'zine'], items };
    board.open(null);
    expect(board.step()).toBe(0);
    expect(board.run.skipped).toBeFalsy();
    board.addProject('projeto-def');
    board.edit('projeto-def', { hover: { key: 'hover/y.jpg' }, title: 'Outro', slug: 'outro' });
    expect(board.step()).toBe(4);
  });

  it('o "Pronto." é final: mexer depois não desfaz', () => {
    const board = new Board();
    board.addProject();
    board.edit('projeto-abc', { hover: { key: 'hover/x.jpg' }, title: 'Zine', slug: 'zine-2' });
    board.run = kit.skip?.(board.run) ?? board.run;
    board.save();
    board.run = kit.clicked?.(board.run, 'view') ?? board.run;
    expect(board.step()).toBe(7);
    board.edit('projeto-abc', { title: 'Outro título' });
    expect(board.step()).toBe(7);
  });

  it('os seletores marcam os controles do quadro de diretório', () => {
    expect(kit.selector('hover')).toBe('[data-dialog-body] [data-field="hover-file"]');
    expect(kit.selector('view')).toBe('[data-dialog-body] [data-public-link]');
    expect(kit.selector('page')).toContain('[data-action="add-text"]');
    expect(kit.suggestions).toBeUndefined();
  });
});
