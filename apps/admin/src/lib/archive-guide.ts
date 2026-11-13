import type { ArchiveItem, ArchiveManifest } from '@gabi/catalog';
import { type ArchiveFilter, archiveFilterCounts, matchesArchiveFilter } from './archive-table';
import { storedText } from './board-ui';

/**
 * Guias do Acervo (#380): uma tarefa sobre uma peça, um passo de cada vez. Lógica pura (sem DOM),
 * para o teste unitário: o passo atual sai sempre do estado observado do quadro, nunca de um
 * botão "próximo", e os passos são sequenciais (um só conta se os anteriores também contam).
 * Nada é guardado: o guia vive na memória da aba e some ao recarregar.
 */

export type GuideTaskId = 'new-piece' | 'date' | 'translate' | 'reorder' | 'remove';

/** Controle que o passo destaca na tela; o `archive-guide-ui.ts` acha o elemento. */
export type GuideTarget =
  | 'new'
  | 'file'
  | 'title'
  | 'date'
  | 'title-en'
  | 'move'
  | 'delete'
  | 'save'
  | 'list';

/** O que o quadro mostra agora. */
export interface GuideSnapshot {
  manifest: ArchiveManifest;
  /** O que está no R2 (carga ou último save). */
  baseline: ArchiveManifest;
  /** Peça aberta no modal (`null` com o modal fechado). */
  selectedId: string | null;
  /** Alterações ainda não salvas. */
  changes: number;
}

/** Um guia em andamento: a tarefa, o catálogo do início e a peça de que ele trata. */
export interface GuideRun {
  task: GuideTaskId;
  start: ArchiveManifest;
  pieceId: string | null;
}

interface GuideStep {
  label: string;
  hint?: string;
  target: GuideTarget;
  done: (run: GuideRun, snap: GuideSnapshot) => boolean;
}

interface GuideTask {
  id: GuideTaskId;
  name: string;
  description: string;
  /** Frase da faixa "Pronto." */
  finished: string;
  /** Filtro que o guia liga ao começar e de onde sai o "Abrir uma". */
  filter?: ArchiveFilter;
  /** Rótulo da contagem de pendências na lista de tarefas. */
  pendingLabel?: string;
  /** O passo atual precisa da peça aberta no modal? */
  needsPiece: (stepIndex: number) => boolean;
  steps: GuideStep[];
}

const NEW_TITLE = 'Nova peça';
const YEAR = /\b\d{4}\b/;
const SAVE_LABEL = 'Clique em Concluir e depois em Salvar';

const itemOf = (manifest: ArchiveManifest, id: string | null): ArchiveItem | undefined =>
  id ? manifest.items[id] : undefined;

const hasYear = (item: ArchiveItem | undefined) => YEAR.test(item?.date ?? '');
const hasEnTitle = (item: ArchiveItem | undefined) =>
  Boolean(item && storedText(item.title, 'en').trim());
const sameOrder = (a: readonly string[], b: readonly string[]) => a.join('\n') === b.join('\n');

/** A peça escolhida já era, no início do guia, uma peça do filtro da tarefa. */
const pickedFromFilter = (filter: ArchiveFilter) => (run: GuideRun) => {
  const item = itemOf(run.start, run.pieceId);
  return Boolean(item && matchesArchiveFilter(item, filter));
};

export const GUIDE_TASKS: readonly GuideTask[] = [
  {
    id: 'new-piece',
    name: 'Subir uma peça nova',
    description: 'Arquivo, título e ano de uma peça que ainda não está no acervo.',
    finished: 'A peça nova está salva com arquivo, título e ano.',
    needsPiece: (step) => step >= 1 && step <= 3,
    steps: [
      {
        label: 'Clique em “Nova peça”',
        target: 'new',
        done: (run) => run.pieceId !== null,
      },
      {
        label: 'Envie o arquivo na janela da peça',
        target: 'file',
        done: (run, snap) => {
          const item = itemOf(snap.manifest, run.pieceId);
          return Boolean(item && !item.key.endsWith('/pending.jpg'));
        },
      },
      {
        label: 'Escreva o título',
        target: 'title',
        done: (run, snap) => {
          const title = storedText(itemOf(snap.manifest, run.pieceId)?.title, 'pt').trim();
          return title !== '' && title !== NEW_TITLE;
        },
      },
      {
        label: 'Coloque o ano em Data',
        hint: 'A peça nova já vem com o ano de hoje: troque se ela for de outro ano.',
        target: 'date',
        done: (run, snap) => hasYear(itemOf(snap.manifest, run.pieceId)),
      },
      {
        label: SAVE_LABEL,
        target: 'save',
        done: (run, snap) => Boolean(itemOf(snap.baseline, run.pieceId)) && snap.changes === 0,
      },
    ],
  },
  {
    id: 'date',
    name: 'Pôr a data numa peça',
    description: 'Escrever o ano de uma peça que está sem data.',
    finished: 'A peça está salva com o ano.',
    filter: 'no-date',
    pendingLabel: 'sem data',
    needsPiece: (step) => step === 1,
    steps: [
      {
        label: 'Abra uma peça sem data',
        target: 'list',
        done: pickedFromFilter('no-date'),
      },
      {
        label: 'Escreva o ano em Data na janela da peça',
        target: 'date',
        done: (run, snap) => hasYear(itemOf(snap.manifest, run.pieceId)),
      },
      {
        label: SAVE_LABEL,
        target: 'save',
        done: (run, snap) => hasYear(itemOf(snap.baseline, run.pieceId)),
      },
    ],
  },
  {
    id: 'translate',
    name: 'Traduzir uma peça para o inglês',
    description: 'Escrever o título em inglês de uma peça.',
    finished: 'A peça está salva com o título em inglês.',
    filter: 'no-en',
    pendingLabel: 'sem inglês',
    needsPiece: (step) => step === 1,
    steps: [
      {
        label: 'Abra uma peça sem Título EN',
        target: 'list',
        done: pickedFromFilter('no-en'),
      },
      {
        label: 'Escreva o Título (EN) na janela da peça',
        target: 'title-en',
        done: (run, snap) => hasEnTitle(itemOf(snap.manifest, run.pieceId)),
      },
      {
        label: SAVE_LABEL,
        target: 'save',
        done: (run, snap) => hasEnTitle(itemOf(snap.baseline, run.pieceId)),
      },
    ],
  },
  {
    id: 'reorder',
    name: 'Mudar a ordem no site',
    description: 'Mover uma peça para cima ou para baixo na galeria.',
    finished: 'A nova ordem está salva.',
    needsPiece: (step) => step === 1,
    steps: [
      {
        label: 'Clique na peça que quer mover',
        target: 'list',
        done: (run) => run.pieceId !== null,
      },
      {
        label: 'Use ↑ ↓ na janela da peça',
        target: 'move',
        done: (run, snap) => !sameOrder(snap.manifest.order, run.start.order),
      },
      {
        label: SAVE_LABEL,
        target: 'save',
        done: (run, snap) => !sameOrder(snap.baseline.order, run.start.order) && snap.changes === 0,
      },
    ],
  },
  {
    id: 'remove',
    name: 'Tirar uma peça do site',
    description: 'Apagar uma peça do acervo.',
    finished: 'A peça saiu do site.',
    needsPiece: (step) => step === 1,
    steps: [
      {
        label: 'Clique na peça',
        target: 'list',
        done: (run) => run.pieceId !== null,
      },
      {
        label: 'Clique em “Apagar peça” na janela da peça',
        target: 'delete',
        done: (run, snap) =>
          Boolean(itemOf(run.start, run.pieceId)) && !itemOf(snap.manifest, run.pieceId),
      },
      {
        label: 'Confira a lista e clique em Salvar',
        hint: 'Até você salvar, a peça continua no site.',
        target: 'save',
        done: (run, snap) => !itemOf(snap.baseline, run.pieceId),
      },
    ],
  },
];

export function guideTask(id: GuideTaskId): GuideTask {
  const task = GUIDE_TASKS.find((candidate) => candidate.id === id);
  if (!task) {
    throw new Error(`Guia desconhecido: ${id}`);
  }
  return task;
}

export function isGuideTaskId(value: string | undefined): value is GuideTaskId {
  return GUIDE_TASKS.some((task) => task.id === value);
}

export function startGuide(task: GuideTaskId, manifest: ArchiveManifest): GuideRun {
  return { task, start: structuredClone(manifest), pieceId: null };
}

/** A peça escolhida já foi editada (o passo depois de "abrir" já conta)? Então não troca mais. */
function pieceLocked(run: GuideRun, snap: GuideSnapshot): boolean {
  const task = guideTask(run.task);
  return run.pieceId !== null && task.steps[1].done(run, snap);
}

/**
 * Qual peça o guia acompanha, a partir do que a Gabi fez. Peça nova: a primeira da lista que não
 * existia no início. Nas outras, a peça aberta (a do filtro da tarefa, quando há filtro), até ela
 * começar a ser editada: depois disso, abrir outra peça não muda o guia.
 */
export function trackPiece(run: GuideRun, snap: GuideSnapshot): GuideRun {
  if (run.task === 'new-piece') {
    const fresh = snap.manifest.order.find((id) => !run.start.items[id]) ?? null;
    return fresh === run.pieceId ? run : { ...run, pieceId: fresh };
  }
  const selected = snap.selectedId;
  if (!selected || selected === run.pieceId || pieceLocked(run, snap)) {
    return run;
  }
  const filter = guideTask(run.task).filter;
  const startItem = run.start.items[selected];
  if (!startItem || (filter && !matchesArchiveFilter(startItem, filter))) {
    return run;
  }
  return { ...run, pieceId: selected };
}

/** Quantos passos já contam, em sequência: o primeiro que falta é o passo atual. */
export function completedSteps(run: GuideRun, snap: GuideSnapshot): number {
  const steps = guideTask(run.task).steps;
  const missing = steps.findIndex((step) => !step.done(run, snap));
  return missing < 0 ? steps.length : missing;
}

/**
 * O passo atual precisa da peça do guia aberta, e ela não está: o cartão oferece reabri-la.
 * `other` = há outra peça aberta no modal (o cartão pede para fechá-la antes).
 */
export function reopenOffer(
  run: GuideRun,
  snap: GuideSnapshot
): { label: string; other: boolean } | null {
  const task = guideTask(run.task);
  const step = completedSteps(run, snap);
  if (step >= task.steps.length || !task.needsPiece(step) || snap.selectedId === run.pieceId) {
    return null;
  }
  if (!itemOf(snap.manifest, run.pieceId)) {
    return null;
  }
  return {
    label: run.task === 'new-piece' ? 'Voltar para a peça nova' : 'Abrir a peça de novo',
    other: snap.selectedId !== null,
  };
}

/** Pendências por guia (as mesmas contagens dos filtros da Tabela) e o total do selo. */
export function guideSuggestions(manifest: ArchiveManifest): {
  total: number;
  byTask: Partial<Record<GuideTaskId, number>>;
} {
  const counts = archiveFilterCounts(manifest);
  const byTask: Partial<Record<GuideTaskId, number>> = {};
  let total = 0;
  for (const task of GUIDE_TASKS) {
    if (task.filter) {
      byTask[task.id] = counts[task.filter];
      total += counts[task.filter];
    }
  }
  return { total, byTask };
}
