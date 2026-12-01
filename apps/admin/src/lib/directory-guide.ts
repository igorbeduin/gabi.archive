import type { DirectoryItem, DirectoryManifest } from '@gabi/catalog';
import type { GuideKit, GuideStepView } from './guide-ui';

/**
 * Guia "Publicar um trabalho novo" (#381) de Trabalhos e Branding, no cartão dos Guias da #380.
 * Lógica pura (sem DOM), como a do Acervo (`archive-guide.ts`): o passo atual sai do estado
 * observado do quadro e os passos são sequenciais. Só dois passos contam pelo que a Gabi clica
 * no cartão ou na ficha: "Pular" (o passo opcional da página) e "Ver no site". Nada é guardado.
 */

/** Título com que "Novo projeto" cria o projeto; o guia não o conta como escrito. */
export const NEW_PROJECT_TITLE = 'Novo projeto';

/** Projeto novo ainda sem fundo de hover: o save recusa até o envio. */
export function isPendingHover(item: DirectoryItem): boolean {
  return item.hover.key.endsWith('/pending.jpg');
}

export type DirectoryGuideTarget =
  | 'new'
  | 'hover'
  | 'title'
  | 'slug'
  | 'page'
  | 'save'
  | 'view'
  | 'close';

/** O que o quadro mostra agora. */
export interface DirectoryGuideSnapshot {
  manifest: DirectoryManifest;
  /** Projetos que estão no R2 (carga ou último save). */
  savedIds: readonly string[];
  /** Projeto aberto no modal (`null` com o modal fechado). */
  selectedId: string | null;
  /** Alterações ainda não salvas. */
  changes: number;
  /** Salvando, ou o último save deixou algo para refazer: não está pronto. */
  savePending: boolean;
  /** Slugs da outra listagem (Branding ↔ Trabalhos dividem `showcase/<slug>.json`). */
  otherSlugs: ReadonlySet<string>;
  /** Mídias e textos da página de cada projeto, pelo id. */
  pageItems: Readonly<Record<string, number>>;
}

/** O guia em andamento: os projetos do início e o projeto novo de que ele trata. */
export interface DirectoryGuideRun {
  task: 'new-project';
  startIds: readonly string[];
  pieceId: string | null;
  /** "Pular" no passo da página do projeto. */
  skipped?: boolean;
  /** Clicou em "Ver no site" no passo final. */
  viewed?: boolean;
  /** Chegou ao "Pronto.": daí em diante o guia não muda mais. */
  finished?: boolean;
}

interface DirectoryGuideStep extends GuideStepView {
  target: DirectoryGuideTarget;
  /** O passo precisa do projeto do guia aberto no modal. */
  inDialog: boolean;
  done: (run: DirectoryGuideRun, snap: DirectoryGuideSnapshot) => boolean;
}

const itemOf = (snap: DirectoryGuideSnapshot, id: string | null): DirectoryItem | undefined =>
  id ? snap.manifest.items[id] : undefined;

/**
 * O slug foi conferido: não é o id gerado pelo "Novo projeto" (`projeto-…`, que fica quando o
 * título é escrito depois do envio do hover), não está vazio e não é de outro projeto, desta
 * listagem ou da outra (#61). Como o título padrão, o slug padrão não conta.
 */
function slugChecked(snap: DirectoryGuideSnapshot, item: DirectoryItem): boolean {
  const slug = item.slug.trim();
  if (slug === item.id) {
    return false;
  }
  const sameBoard = Object.values(snap.manifest.items).some(
    (other) => other.id !== item.id && other.slug === slug
  );
  return slug !== '' && !sameBoard && !snap.otherSlugs.has(slug);
}

const STEPS: readonly DirectoryGuideStep[] = [
  {
    label: 'Clique em “Novo projeto”',
    target: 'new',
    inDialog: false,
    done: (run) => run.pieceId !== null,
  },
  {
    label: 'Envie o fundo de hover na janela do projeto',
    hint: 'É a imagem ou o vídeo que aparece ao passar o mouse na listagem.',
    target: 'hover',
    inDialog: true,
    done: (run, snap) => {
      const item = itemOf(snap, run.pieceId);
      return Boolean(item && !isPendingHover(item));
    },
  },
  {
    label: 'Escreva o título (PT)',
    target: 'title',
    inDialog: true,
    done: (run, snap) => {
      const title = itemOf(snap, run.pieceId)?.title.trim() ?? '';
      return title !== '' && title !== NEW_PROJECT_TITLE;
    },
  },
  {
    label: 'Escreva o endereço da página (slug)',
    hint: 'É o fim do link do projeto no site, por exemplo “zine-do-guia”.',
    target: 'slug',
    inDialog: true,
    done: (run, snap) => {
      const item = itemOf(snap, run.pieceId);
      return Boolean(item && slugChecked(snap, item));
    },
  },
  {
    label: 'Opcional: adicione mídias e textos da página do projeto',
    // O cartão fica inerte com o modal aberto: o "Pular" só vale depois do Concluir.
    hint: 'Use “Adicionar arquivo” ou “Adicionar texto”. Para pular, clique em Concluir e depois em “Pular”.',
    optional: true,
    target: 'page',
    inDialog: true,
    done: (run, snap) => Boolean(run.skipped || (run.pieceId && snap.pageItems[run.pieceId])),
  },
  {
    label: 'Clique em Concluir e depois em Salvar',
    target: 'save',
    inDialog: false,
    done: (run, snap) =>
      Boolean(run.pieceId && snap.savedIds.includes(run.pieceId)) &&
      snap.changes === 0 &&
      !snap.savePending,
  },
  {
    label: 'Clique em “Ver no site” na janela do projeto',
    target: 'view',
    inDialog: true,
    done: (run) => Boolean(run.viewed),
  },
];

export const DIRECTORY_GUIDE_TASK = {
  id: 'new-project',
  name: 'Publicar um trabalho novo',
  description: 'Fundo de hover, título e endereço de um projeto que ainda não está na lista.',
  finished: 'O projeto novo está salvo e no site.',
  steps: STEPS,
} as const;

/** O cartão diz "Pronto." só quando todos contam, em sequência. */
export function completedProjectSteps(
  run: DirectoryGuideRun,
  snap: DirectoryGuideSnapshot
): number {
  if (run.finished) {
    return STEPS.length;
  }
  const missing = STEPS.findIndex((step) => !step.done(run, snap));
  return missing < 0 ? STEPS.length : missing;
}

/**
 * O projeto do guia é o primeiro que surgiu depois do início, e fica esse (um segundo "Novo
 * projeto" não troca). Se ele sumir da lista (apagado no meio), o guia volta ao primeiro passo,
 * sem o "Pular" de antes. No "Pronto.", nada muda mais.
 */
export function trackProject(run: DirectoryGuideRun, snap: DirectoryGuideSnapshot) {
  if (run.finished) {
    return run;
  }
  let next = run;
  if (next.pieceId !== null && !snap.manifest.items[next.pieceId]) {
    next = { task: run.task, startIds: run.startIds, pieceId: null };
  }
  if (next.pieceId === null) {
    const fresh = snap.manifest.order.find((id) => !next.startIds.includes(id)) ?? null;
    next = fresh === null ? next : { ...next, pieceId: fresh };
  }
  return completedProjectSteps(next, snap) >= STEPS.length ? { ...next, finished: true } : next;
}

/** O passo atual precisa do projeto do guia aberto, e ele não está: o cartão oferece reabri-lo. */
export function reopenProjectOffer(
  run: DirectoryGuideRun,
  snap: DirectoryGuideSnapshot
): { label: string; other: boolean } | null {
  const step = STEPS[completedProjectSteps(run, snap)];
  if (!step?.inDialog || snap.selectedId === run.pieceId || !itemOf(snap, run.pieceId)) {
    return null;
  }
  return { label: 'Voltar para o projeto novo', other: snap.selectedId !== null };
}

/**
 * Controle que o anel marca agora, ou `null`. Com outro projeto aberto num passo que precisa do
 * projeto do guia, só o Concluir; com o modal aberto num passo de fora dele (Novo projeto,
 * Salvar), também o Concluir: esses botões ficam atrás do fundo.
 */
export function currentProjectTarget(
  run: DirectoryGuideRun,
  snap: DirectoryGuideSnapshot,
  dialogOpen: boolean
): DirectoryGuideTarget | null {
  const step = STEPS[completedProjectSteps(run, snap)];
  if (!step) {
    return null;
  }
  if (step.inDialog && snap.selectedId !== run.pieceId) {
    return dialogOpen ? 'close' : null;
  }
  return dialogOpen && !step.inDialog ? 'close' : step.target;
}

const inDialog = (selector: string) => `[data-dialog-body] ${selector}`;

const DIRECTORY_TARGETS: Record<DirectoryGuideTarget, string> = {
  new: '[data-action="new"]',
  hover: inDialog('[data-field="hover-file"]'),
  title: inDialog('[data-field="title"]'),
  slug: inDialog('[data-field="slug"]'),
  page: `${inDialog('[data-action="add-media"]')}, ${inDialog('[data-action="add-text"]')}`,
  save: '[data-action="save"]',
  view: inDialog('[data-public-link]'),
  close: inDialog('.admin-dialog__done'),
};

/** O guia de Trabalhos e Branding para o cartão do menu (`mountGuide`, em `guide-ui.ts`). */
export const DIRECTORY_GUIDE: GuideKit<DirectoryGuideRun, DirectoryGuideSnapshot> = {
  tasks: [DIRECTORY_GUIDE_TASK],
  start: (_task, snap) => ({
    task: 'new-project',
    startIds: [...snap.manifest.order],
    pieceId: null,
  }),
  track: trackProject,
  completedSteps: completedProjectSteps,
  reopenOffer: reopenProjectOffer,
  currentTarget: currentProjectTarget,
  // Sem `suggestions`: nada a contar, o selo fica escondido.
  selector: (target) => DIRECTORY_TARGETS[target as DirectoryGuideTarget],
  skip: (run) => ({ ...run, skipped: true }),
  clicked: (run, target) => (target === 'view' ? { ...run, viewed: true } : run),
  dialog: '[data-project-dialog]',
  text: {
    loading: 'A lista ainda está carregando.',
    loadFailed: 'Não consegui carregar a lista. Recarregue a página.',
    otherOpen: 'Você abriu outro projeto.',
  },
};
