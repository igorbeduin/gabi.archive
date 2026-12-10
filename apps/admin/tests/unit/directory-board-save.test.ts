// @vitest-environment jsdom
import { DB_DOCUMENT, type DirectoryManifest, type ShowcaseCase } from '@gabi/catalog';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SAVED_TOAST } from '../../src/lib/board-ui';
import { mountDirectoryBoard } from '../../src/lib/directory-board';
import { documentVersion, STALE_DOCUMENT_ERROR } from '../../src/lib/document-version';

/**
 * #491 — o save de Branding/Trabalhos grava cópias dos cases tiradas junto com a da listagem:
 * uma edição feita no modal enquanto o PUT da listagem ainda roda não entra no PUT do case e
 * continua contada como alteração não salva.
 */

const api = vi.hoisted(() => ({
  /** O R2: documento por caminho (`showcase/<slug>.json`). */
  docs: new Map<string, unknown>(),
  /** Corpo de cada PUT de case, serializado na hora da chamada (como o `fetch` faz). */
  casePuts: [] as { slug: string; body: ShowcaseCase }[],
  /** Slugs que o DELETE tirou do R2. */
  deletes: [] as string[],
  /** Cada DELETE pedido, com a versão base que a aba mandou (#590). */
  deleteCalls: [] as { slug: string; base: unknown }[],
  /** Segura o próximo PUT da listagem até o teste liberar. */
  holdCatalog: null as Promise<void> | null,
  /** PUT de case que falha (status HTTP). */
  failPut: new Map<string, number>(),
  /** DELETE que falha: status HTTP, ou `'gone'` = apaga no R2 e a resposta se perde (rede). */
  failDelete: new Map<string, number | 'gone'>(),
  /** Leituras do banco (`httpDbReader`) seguradas por caminho até o teste liberar. */
  holdReads: new Map<string, Promise<void>>(),
  /** Segura a próxima releitura do case do modal (`fetchShowcaseFromR2`). */
  holdShowcaseRead: null as Promise<void> | null,
  /** A próxima releitura do case do modal falha com este erro (rede, timeout). */
  showcaseReadError: null as Error | null,
  /** A leitura desta listagem falha com 500 (não 404). */
  failCatalogRead: null as string | null,
}));

vi.mock('../../src/lib/admin-api', async (importActual) => {
  const actual = await importActual<typeof import('../../src/lib/admin-api')>();
  const { documentVersion, STALE_DOCUMENT_ERROR } = await import('../../src/lib/document-version');
  const { DB_DOCUMENT: paths } = await import('@gabi/catalog');
  /** Versão do documento hoje no R2 falso (`null` = ausente), como o servidor calcula. */
  const stored = async (path: string) => {
    const doc = api.docs.get(path);
    return doc === undefined ? null : documentVersion(doc);
  };
  return {
    ...actual,
    fetchCatalogFromR2: vi.fn(async (name: string) => {
      if (api.failCatalogRead === name) {
        throw new actual.AdminApiError('500', 500);
      }
      const doc = api.docs.get(`catalogs/${name}.json`);
      if (doc === undefined) {
        throw new actual.AdminApiError('404', 404);
      }
      return structuredClone(doc);
    }),
    fetchShowcaseFromR2: vi.fn(async (slug: string) => {
      const hold = api.holdShowcaseRead;
      api.holdShowcaseRead = null;
      const doc = structuredClone(api.docs.get(paths.showcase(slug)));
      await hold;
      const error = api.showcaseReadError;
      api.showcaseReadError = null;
      if (error) {
        throw error;
      }
      return doc === undefined
        ? null
        : { showcase: doc as ShowcaseCase, version: await documentVersion(doc) };
    }),
    // Como o `/api/db/check`: compara cada case com o R2 (a listagem não entra no R2 falso).
    assertUnchanged: vi.fn(async (bases: Record<string, unknown>) => {
      for (const [path, base] of Object.entries(bases)) {
        if (path.startsWith('showcase/') && (await stored(path)) !== base) {
          throw new actual.AdminApiError(STALE_DOCUMENT_ERROR, 409);
        }
      }
    }),
    putCatalog: vi.fn(async (name: string, manifest: unknown) => {
      const hold = api.holdCatalog;
      api.holdCatalog = null;
      await hold;
      api.docs.set(`catalogs/${name}.json`, structuredClone(manifest));
      return 'catalog-v2';
    }),
    putShowcase: vi.fn(async (slug: string, showcase: ShowcaseCase, base: unknown) => {
      const status = api.failPut.get(slug);
      if (status !== undefined) {
        throw new actual.AdminApiError(`${status}`, status);
      }
      const path = paths.showcase(slug);
      if ((await stored(path)) !== base) {
        throw new actual.AdminApiError(STALE_DOCUMENT_ERROR, 409);
      }
      const body = JSON.parse(JSON.stringify(showcase)) as ShowcaseCase;
      api.casePuts.push({ slug, body });
      api.docs.set(path, body);
      return documentVersion(body);
    }),
    // Como o servidor da #590, mas sem base apaga direto: é o cliente de antes da correção (o
    // servidor de verdade responde 428), para os testes provarem que a base vai no pedido.
    deleteShowcase: vi.fn(async (slug: string, base?: unknown) => {
      api.deleteCalls.push({ slug, base });
      const path = paths.showcase(slug);
      const failure = api.failDelete.get(slug);
      if (failure === 'gone') {
        api.docs.delete(path);
        throw new TypeError('Failed to fetch');
      }
      if (failure !== undefined) {
        throw new actual.AdminApiError(`${failure}`, failure);
      }
      const current = await stored(path);
      if (base !== undefined && current !== null && current !== base) {
        throw new actual.AdminApiError(STALE_DOCUMENT_ERROR, 409);
      }
      if (current !== null) {
        api.docs.delete(path);
        api.deletes.push(slug);
      }
    }),
    reindexDatabase: vi.fn(async () => ({ projects: 1 })),
    pruneMedia: vi.fn(async () => ({ deleted: [], kept: [], failed: [] })),
  };
});

vi.mock('@gabi/catalog/fetch', () => ({
  httpDbReader: () => async (path: string) => {
    const hold = api.holdReads.get(path);
    api.holdReads.delete(path);
    await hold;
    return structuredClone(api.docs.get(path) ?? null);
  },
}));

const listing: DirectoryManifest = {
  version: 1,
  catalog: 'directory',
  category: 'branding',
  order: ['a-leste'],
  items: {
    'a-leste': {
      id: 'a-leste',
      slug: 'a-leste',
      title: 'A Leste',
      category: 'branding',
      hover: { key: 'hover/a-leste.jpg', width: 800, height: 500 },
    },
  },
};

const stored: ShowcaseCase = {
  title: 'A Leste',
  slug: 'a-leste',
  category: 'branding',
  media: [{ type: 'text', text: 'Texto do R2' }],
  videoPreview: 'hover/a-leste.jpg',
};

/** O mínimo do `DirectoryBoard.astro` que o quadro procura. */
const BOARD_MARKUP = `
  <span data-total-count></span>
  <input type="search" data-search-input />
  <button type="button" data-action="new" disabled>Novo projeto</button>
  <button type="button" data-action="save" disabled>Salvar</button>
  <p data-load-notice hidden></p>
  <div data-list></div>
  <span data-r2-status></span>
  <span role="status" data-save-status></span>
  <dialog data-project-dialog><div data-dialog-body></div></dialog>
  <div data-toast aria-hidden="true"></div><p data-toast-live="board" role="status" aria-live="polite"></p>`;

function gate() {
  let release = () => {};
  const opened = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { opened, release };
}

async function mountBoard(): Promise<HTMLElement> {
  const root = document.createElement('div');
  root.dataset.category = 'branding';
  root.innerHTML = BOARD_MARKUP;
  document.body.append(root);
  await mountDirectoryBoard(root);
  return root;
}

const saveStatus = (root: HTMLElement) => root.querySelector('[data-save-status]')?.textContent;

function type(root: HTMLElement, selector: string, value: string) {
  const field = root.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector);
  if (!field) {
    throw new Error(`campo ${selector} não está no modal`);
  }
  field.value = value;
  field.dispatchEvent(new Event('input', { bubbles: true }));
}

async function openProject(root: HTMLElement) {
  root.querySelector<HTMLButtonElement>('[data-list] [data-action="select"]')?.click();
  await vi.waitFor(() => expect(root.querySelector('[data-field="text-body"]')).not.toBeNull());
}

/** Clica em Salvar com o PUT da listagem segurado e devolve quem o libera. */
async function startSave(root: HTMLElement) {
  const catalogPut = gate();
  api.holdCatalog = catalogPut.opened;
  const putsBefore = api.casePuts.length;
  root.querySelector<HTMLButtonElement>('[data-action="save"]')?.click();
  // O PUT da listagem saiu e ainda não respondeu; nenhum PUT de case saiu.
  await vi.waitFor(() => expect(api.holdCatalog).toBeNull());
  expect(api.casePuts).toHaveLength(putsBefore);
  return catalogPut;
}

/** Libera o PUT da listagem e espera o toast do fim do save. */
async function finishSave(root: HTMLElement, release: () => void) {
  const toast = root.querySelector('[data-toast]') as HTMLElement;
  toast.textContent = '';
  release();
  await vi.waitFor(() => expect(toast.textContent).not.toBe(''));
}

const pt = (text: ShowcaseCase['media'][number] | undefined) =>
  text?.type === 'text' ? (typeof text.text === 'string' ? text.text : text.text.pt) : undefined;

beforeEach(() => {
  // O jsdom não tem `showModal`; o modal só precisa abrir e fechar.
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.open = false;
    this.dispatchEvent(new Event('close'));
  };
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  api.docs = new Map<string, unknown>([
    ['catalogs/branding.json', listing],
    [DB_DOCUMENT.showcase('a-leste'), stored],
  ]);
  api.casePuts = [];
  api.deletes = [];
  api.deleteCalls = [];
  api.holdCatalog = null;
  api.failPut = new Map();
  api.failDelete = new Map();
  api.holdReads = new Map();
  api.holdShowcaseRead = null;
  api.showcaseReadError = null;
  api.failCatalogRead = null;
  localStorage.clear();
});

afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('save de Branding com edição durante o PUT da listagem (#491)', () => {
  it('o PUT do case leva o texto de antes, e o texto novo continua contado', async () => {
    const root = await mountBoard();
    await openProject(root);
    type(root, '[data-field="text-body"][data-index="0"]', 'Antes do save');
    expect(saveStatus(root)).toBe('1 alteração não salva');

    const catalogPut = await startSave(root);
    type(root, '[data-field="text-body"][data-index="0"]', 'Durante o save');
    await finishSave(root, catalogPut.release);

    expect(api.casePuts.map((put) => put.slug)).toEqual(['a-leste']);
    expect(pt(api.casePuts[0]?.body.media[0])).toBe('Antes do save');
    expect(saveStatus(root)).toBe('1 alteração não salva');

    // O save seguinte grava o texto que ficou na aba, e a contagem zera.
    const second = await startSave(root);
    await finishSave(root, second.release);
    expect(pt(api.casePuts.at(-1)?.body.media[0])).toBe('Durante o save');
    expect(saveStatus(root)).toBe('Alterações salvas.');
  });

  it('slug trocado durante o save: grava o case no slug antigo e só o próximo save o apaga', async () => {
    const root = await mountBoard();
    await openProject(root);
    type(root, '[data-field="text-body"][data-index="0"]', 'Antes do save');

    const catalogPut = await startSave(root);
    type(root, '[data-field="slug"]', 'a-leste-novo');
    await finishSave(root, catalogPut.release);

    // O documento gravado é o do slug que a listagem gravada usa, com esse mesmo slug.
    expect(api.casePuts.map((put) => [put.slug, put.body.slug])).toEqual([['a-leste', 'a-leste']]);
    expect(api.deletes).toEqual([]);
    expect(saveStatus(root)).toBe('1 alteração não salva');

    // O próximo save grava o slug novo e só então tira o antigo do bucket (#462).
    const second = await startSave(root);
    await finishSave(root, second.release);
    expect(api.casePuts.at(-1)?.slug).toBe('a-leste-novo');
    expect(api.casePuts.at(-1)?.body.slug).toBe('a-leste-novo');
    expect(api.deletes).toEqual(['a-leste']);
    expect(saveStatus(root)).toBe('Alterações salvas.');
  });
});

/* ---------- #590: sobras da #462 e da #464 ---------- */

function project(slug: string) {
  return {
    id: slug,
    slug,
    title: slug,
    category: 'branding' as const,
    hover: { key: `hover/${slug}.jpg`, width: 800, height: 500 },
  };
}

function caseOf(slug: string, text: string): ShowcaseCase {
  return {
    title: slug,
    slug,
    category: 'branding',
    media: [{ type: 'text', text }],
    videoPreview: `hover/${slug}.jpg`,
  };
}

function listingOf(slugs: string[]) {
  return {
    version: 1,
    catalog: 'directory',
    category: 'branding',
    order: slugs,
    items: Object.fromEntries(slugs.map((slug) => [slug, project(slug)])),
  };
}

/** Branding no R2 com estes projetos, cada um com o case "Texto de <slug>". */
function seed(slugs: string[]) {
  api.docs = new Map<string, unknown>([
    ['catalogs/branding.json', listingOf(slugs)],
    ...slugs.map((slug): [string, unknown] => [
      DB_DOCUMENT.showcase(slug),
      caseOf(slug, `Texto de ${slug}`),
    ]),
  ]);
}

const caseText = (slug: string) =>
  pt((api.docs.get(DB_DOCUMENT.showcase(slug)) as ShowcaseCase | undefined)?.media[0]);

const modalSlug = (root: HTMLElement) =>
  root.querySelector<HTMLInputElement>('[data-dialog-body] [data-field="slug"]')?.value;

const modalText = (root: HTMLElement) =>
  root.querySelector<HTMLTextAreaElement>('[data-dialog-body] [data-field="text-body"]')?.value;

const toastText = (root: HTMLElement) => root.querySelector('[data-toast]')?.textContent ?? '';

/** Abre o projeto `id` pela linha da tabela e espera o modal mostrar o slug dele. */
async function openRow(root: HTMLElement, id: string, slug = id) {
  root
    .querySelector<HTMLButtonElement>(`[data-list] [data-action="select"][data-id="${id}"]`)
    ?.click();
  await vi.waitFor(() => expect(modalSlug(root)).toBe(slug));
}

/** Clica em Salvar e espera o toast do fim do save. */
async function saveNow(root: HTMLElement): Promise<string> {
  const toast = root.querySelector('[data-toast]') as HTMLElement;
  toast.textContent = '';
  root.querySelector<HTMLButtonElement>('[data-action="save"]')?.click();
  await vi.waitFor(() => expect(toast.textContent).not.toBe(''));
  return toast.textContent ?? '';
}

/** Recarrega a página: o quadro sai e monta de novo, com o mesmo `localStorage`. */
async function reload(): Promise<HTMLElement> {
  document.body.innerHTML = '';
  return mountBoard();
}

describe('DELETE do case com a versão base (#590, item 1)', () => {
  it('troca de slug: o DELETE leva a versão carregada e não apaga o case que a outra listagem gravou', async () => {
    seed(['a-leste']);
    const root = await mountBoard();
    await openRow(root, 'a-leste');
    const loaded = await documentVersion(caseOf('a-leste', 'Texto de a-leste'));
    type(root, '[data-field="slug"]', 'a-novo');

    const catalogPut = await startSave(root);
    // Trabalhos grava um case no slug que acabou de sair de Branding.
    const fromTrabalhos = { ...caseOf('a-leste', 'De Trabalhos'), category: 'trabalhos' };
    api.docs.set(DB_DOCUMENT.showcase('a-leste'), fromTrabalhos);
    await finishSave(root, catalogPut.release);

    expect(api.deleteCalls).toEqual([{ slug: 'a-leste', base: loaded }]);
    expect(caseText('a-leste')).toBe('De Trabalhos');
    expect(toastText(root)).toContain(STALE_DOCUMENT_ERROR);
  });

  it('apagar projeto: o DELETE também leva a versão carregada', async () => {
    seed(['a-leste', 'b-oeste']);
    const root = await mountBoard();
    await openRow(root, 'b-oeste');
    root.querySelector<HTMLButtonElement>('[data-dialog-body] [data-action="delete"]')?.click();
    expect(await saveNow(root)).toBe(SAVED_TOAST);
    expect(api.deleteCalls).toEqual([
      { slug: 'b-oeste', base: await documentVersion(caseOf('b-oeste', 'Texto de b-oeste')) },
    ]);
  });
});

describe('fila de deletes sobrevive ao recarregar (#590, item 2)', () => {
  it('DELETE que falhou: depois de recarregar, o próximo save tira o slug antigo do R2', async () => {
    seed(['a-leste']);
    const root = await mountBoard();
    await openRow(root, 'a-leste');
    type(root, '[data-field="slug"]', 'a-novo');
    api.failDelete.set('a-leste', 500);
    expect(await saveNow(root)).toContain('cases não removidos: a-leste');
    api.failDelete.clear();

    const again = await reload();
    expect(saveStatus(again)).not.toBe('Tudo salvo');
    expect(await saveNow(again)).toBe(SAVED_TOAST);
    expect(api.deletes).toEqual(['a-leste']);
    expect(api.docs.has(DB_DOCUMENT.showcase('a-novo'))).toBe(true);
  });

  it('PUT do slug novo falhou: depois de recarregar, o case vem do slug antigo e nada se perde', async () => {
    seed(['a-leste']);
    const root = await mountBoard();
    await openRow(root, 'a-leste');
    type(root, '[data-field="slug"]', 'a-novo');
    api.failPut.set('a-novo', 409);
    expect(await saveNow(root)).toContain(STALE_DOCUMENT_ERROR);
    api.failPut.clear();
    // O antigo ficou (segurado) e o novo não existe: o conteúdo está só no slug antigo.
    expect(caseText('a-leste')).toBe('Texto de a-leste');
    expect(api.docs.has(DB_DOCUMENT.showcase('a-novo'))).toBe(false);

    const again = await reload();
    // O projeto (id a-leste) está no slug a-novo na listagem gravada, com o texto de antes.
    await openRow(again, 'a-leste', 'a-novo');
    expect(modalText(again)).toBe('Texto de a-leste');
    expect(await saveNow(again)).toBe(SAVED_TOAST);
    expect(caseText('a-novo')).toBe('Texto de a-leste');
    expect(api.deletes).toEqual(['a-leste']);
  });
});

describe('slug liberado por outro projeto só volta a ser usado depois do save (#590, item 3)', () => {
  it('Y troca b→c e X tenta a→b: recusa, e o save não sobrescreve o case de Y', async () => {
    seed(['a-leste', 'b-oeste']);
    const root = await mountBoard();
    await openRow(root, 'b-oeste');
    type(root, '[data-field="slug"]', 'c-sul');
    await openRow(root, 'a-leste');
    type(root, '[data-field="slug"]', 'b-oeste');
    expect(toastText(root)).toContain('b-oeste');

    // O PUT de c falha: o case de Y continua inteiro em b.
    api.failPut.set('c-sul', 500);
    await saveNow(root);
    expect(api.casePuts.map((put) => put.slug)).toEqual(['a-leste']);
    expect(caseText('b-oeste')).toBe('Texto de b-oeste');
  });
});

describe('save não trava por slug que a aba não carregou (#590, itens 7 e 8)', () => {
  it('projeto novo apagado num slug com documento órfão antigo: salva e não apaga o órfão', async () => {
    seed(['a-leste']);
    api.docs.set(DB_DOCUMENT.showcase('velho'), caseOf('velho', 'Órfão antigo'));
    const root = await mountBoard();
    root.querySelector<HTMLButtonElement>('[data-action="new"]')?.click();
    await vi.waitFor(() => expect(modalSlug(root)).toMatch(/^projeto-/));
    type(root, '[data-field="slug"]', 'velho');
    root.querySelector<HTMLButtonElement>('[data-dialog-body] [data-action="delete"]')?.click();
    await openRow(root, 'a-leste');
    type(root, '[data-field="text-body"][data-index="0"]', 'Editado');

    expect(await saveNow(root)).toBe(SAVED_TOAST);
    // O órfão fica para a lista do dono (item 6), sem DELETE.
    expect(api.deleteCalls).toEqual([]);
    expect(caseText('velho')).toBe('Órfão antigo');
  });

  it('DELETE que apagou no R2 mas perdeu a resposta: o save seguinte não fica preso', async () => {
    seed(['a-leste', 'b-oeste']);
    const root = await mountBoard();
    await openRow(root, 'b-oeste');
    root.querySelector<HTMLButtonElement>('[data-dialog-body] [data-action="delete"]')?.click();
    api.failDelete.set('b-oeste', 'gone');
    expect(await saveNow(root)).toContain('cases não removidos: b-oeste');
    api.failDelete.clear();
    expect(api.docs.has(DB_DOCUMENT.showcase('b-oeste'))).toBe(false);

    expect(await saveNow(root)).toBe(SAVED_TOAST);
  });
});

describe('slug trocado durante as leituras do save (#590, item 9)', () => {
  it('o slug que o save grava não é apagado logo em seguida', async () => {
    seed(['a-leste', 'b-oeste']);
    const root = await mountBoard();
    // b-oeste → b-novo: o save lê o b-novo no R2 (a aba não o carregou).
    await openRow(root, 'b-oeste');
    type(root, '[data-field="slug"]', 'b-novo');
    const read = gate();
    api.holdReads.set(DB_DOCUMENT.showcase('b-novo'), read.opened);
    const toast = root.querySelector('[data-toast]') as HTMLElement;
    toast.textContent = '';
    root.querySelector<HTMLButtonElement>('[data-action="save"]')?.click();
    await vi.waitFor(() => expect(api.holdReads.size).toBe(0));

    // Durante a leitura, a-leste troca de slug.
    await openRow(root, 'a-leste');
    type(root, '[data-field="slug"]', 'a-outro');
    read.release();
    await vi.waitFor(() => expect(toast.textContent).not.toBe(''));

    expect(api.casePuts.map((put) => put.slug)).toEqual(['a-leste', 'b-novo']);
    expect(api.deletes).toEqual(['b-oeste']);
    expect(caseText('a-leste')).toBe('Texto de a-leste');
  });
});

describe('releitura do case no modal (#590, itens 10 a 12)', () => {
  it('GET antigo que chega depois do save não volta a versão do case (item 10)', async () => {
    seed(['a-leste']);
    const root = await mountBoard();
    // A releitura do modal sai ao abrir (sem alteração) e só responde depois do save, com o case
    // de antes dele.
    const read = gate();
    api.holdShowcaseRead = read.opened;
    await openRow(root, 'a-leste');
    await vi.waitFor(() => expect(api.holdShowcaseRead).toBeNull());
    type(root, '[data-field="text-body"][data-index="0"]', 'Primeiro save');
    expect(await saveNow(root)).toBe(SAVED_TOAST);
    read.release();
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(modalText(root)).toBe('Primeiro save');
    type(root, '[data-field="text-body"][data-index="0"]', 'Segundo save');
    expect(await saveNow(root)).toBe(SAVED_TOAST);
    expect(caseText('a-leste')).toBe('Segundo save');
  });

  it('releitura que falha (rede, timeout) vira aviso, não rejeição sem tratamento (item 11)', async () => {
    seed(['a-leste']);
    const root = await mountBoard();
    const rejections: unknown[] = [];
    const onRejection = (reason: unknown) => rejections.push(reason);
    process.on('unhandledRejection', onRejection);
    try {
      api.showcaseReadError = new DOMException('The operation timed out.', 'TimeoutError');
      await openRow(root, 'a-leste');
      await vi.waitFor(() => expect(toastText(root)).toContain('Não foi possível reler o case'));
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(rejections).toEqual([]);
      expect(modalText(root)).toBe('Texto de a-leste');
    } finally {
      process.off('unhandledRejection', onRejection);
    }
  });

  it('com alteração não salva, abrir pela linha não relê o case do R2 (item 12)', async () => {
    seed(['a-leste', 'b-oeste']);
    const root = await mountBoard();
    await openRow(root, 'a-leste');
    type(root, '[data-field="text-body"][data-index="0"]', 'Não salvo');
    api.docs.set(DB_DOCUMENT.showcase('b-oeste'), caseOf('b-oeste', 'Mudou no R2'));
    await openRow(root, 'b-oeste');
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(modalText(root)).toBe('Texto de b-oeste');
    expect(saveStatus(root)).toBe('1 alteração não salva');
  });

  it('com alteração não salva, a Próxima também não relê o case do R2 (item 12)', async () => {
    seed(['a-leste', 'b-oeste']);
    const root = await mountBoard();
    await openRow(root, 'a-leste');
    type(root, '[data-field="text-body"][data-index="0"]', 'Não salvo');
    api.docs.set(DB_DOCUMENT.showcase('b-oeste'), caseOf('b-oeste', 'Mudou no R2'));
    root.querySelector<HTMLButtonElement>('[data-dialog-body] [data-action="next"]')?.click();
    await vi.waitFor(() => expect(modalSlug(root)).toBe('b-oeste'));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(modalText(root)).toBe('Texto de b-oeste');
  });

  it('sem alteração, a mesma Próxima relê o case do R2 (o teste acima depende do guard)', async () => {
    seed(['a-leste', 'b-oeste']);
    const root = await mountBoard();
    await openRow(root, 'a-leste');
    api.docs.set(DB_DOCUMENT.showcase('b-oeste'), caseOf('b-oeste', 'Mudou no R2'));
    root.querySelector<HTMLButtonElement>('[data-dialog-body] [data-action="next"]')?.click();
    await vi.waitFor(() => expect(modalText(root)).toBe('Mudou no R2'));
  });
});

describe('fila guardada só apaga o documento que ela deixou (#590, B1 do review)', () => {
  it('outra listagem gravou no slug depois do DELETE que falhou: o reload não apaga o case dela', async () => {
    seed(['a-leste', 'b-oeste']);
    const root = await mountBoard();
    await openRow(root, 'b-oeste');
    root.querySelector<HTMLButtonElement>('[data-dialog-body] [data-action="delete"]')?.click();
    api.failDelete.set('b-oeste', 500);
    expect(await saveNow(root)).toContain('cases não removidos: b-oeste');
    api.failDelete.clear();
    // Trabalhos usou b-oeste para T e trocou para t-novo, com o PUT de t-novo falhando: o case de T
    // só existe em b-oeste, que nenhuma listagem lista.
    api.docs.set(DB_DOCUMENT.showcase('b-oeste'), {
      ...caseOf('b-oeste', 'Case de T'),
      category: 'trabalhos',
    });
    api.docs.set('catalogs/trabalhos.json', {
      version: 1,
      catalog: 'directory',
      category: 'trabalhos',
      order: ['t'],
      items: { t: { ...project('t-novo'), id: 't', category: 'trabalhos' } },
    });
    const again = await reload();
    await openRow(again, 'a-leste');
    type(again, '[data-field="text-body"][data-index="0"]', 'Editado');
    expect(await saveNow(again)).toBe(SAVED_TOAST);
    expect(api.deleteCalls.map((call) => call.slug)).toEqual(['b-oeste']);
    expect(caseText('b-oeste')).toBe('Case de T');
  });

  it('held: só traz de volta o documento que a fila deixou, não um que mudou depois', async () => {
    seed(['a-leste']);
    const root = await mountBoard();
    await openRow(root, 'a-leste');
    type(root, '[data-field="slug"]', 'a-novo');
    api.failPut.set('a-novo', 500);
    await saveNow(root);
    api.failPut.clear();
    api.docs.set(DB_DOCUMENT.showcase('a-leste'), caseOf('a-leste', 'Gravado depois'));

    const again = await reload();
    await openRow(again, 'a-leste', 'a-novo');
    expect(modalText(again)).toBeUndefined();
    expect(caseText('a-leste')).toBe('Gravado depois');
  });
});

describe('mais casos da fila guardada (#590, S3 do review)', () => {
  it('slug automático do título não pega o slug de um projeto apagado ainda não salvo', async () => {
    seed(['a-leste', 'b-oeste']);
    const root = await mountBoard();
    await openRow(root, 'b-oeste');
    root.querySelector<HTMLButtonElement>('[data-dialog-body] [data-action="delete"]')?.click();
    root.querySelector<HTMLButtonElement>('[data-action="new"]')?.click();
    await vi.waitFor(() => expect(modalSlug(root)).toMatch(/^projeto-/));
    type(root, '[data-field="title"]', 'B Oeste');
    expect(modalSlug(root)).toBe('b-oeste-2');
  });

  it('aba fechada depois da listagem nova e antes dos PUTs: o case volta ao recarregar', async () => {
    seed(['a-leste']);
    const root = await mountBoard();
    await openRow(root, 'a-leste');
    type(root, '[data-field="slug"]', 'a-novo');
    // O PUT da listagem fica segurado; a listagem nova "chega" ao R2 e a aba fecha antes dos PUTs.
    await startSave(root);
    api.docs.set('catalogs/branding.json', {
      ...listingOf(['a-leste']),
      items: { 'a-leste': { ...project('a-leste'), slug: 'a-novo' } },
    });

    const again = await reload();
    await openRow(again, 'a-leste', 'a-novo');
    expect(modalText(again)).toBe('Texto de a-leste');
    expect(await saveNow(again)).toBe(SAVED_TOAST);
    expect(caseText('a-novo')).toBe('Texto de a-leste');
    expect(api.deletes).toEqual(['a-leste']);
  });

  it('held com a outra listagem ilegível: espera a próxima carga, sem apagar nem adotar', async () => {
    seed(['a-leste']);
    const root = await mountBoard();
    await openRow(root, 'a-leste');
    type(root, '[data-field="slug"]', 'a-novo');
    api.failPut.set('a-novo', 500);
    await saveNow(root);
    api.failPut.clear();

    api.failCatalogRead = 'trabalhos';
    const blind = await reload();
    await openRow(blind, 'a-leste', 'a-novo');
    expect(modalText(blind)).toBeUndefined();
    expect(api.deleteCalls).toEqual([]);

    api.failCatalogRead = null;
    const again = await reload();
    await openRow(again, 'a-leste', 'a-novo');
    expect(modalText(again)).toBe('Texto de a-leste');
  });

  it('fila restaurada com deletes a fazer: o quadro avisa os slugs ao carregar (S-b)', async () => {
    seed(['a-leste', 'b-oeste']);
    const root = await mountBoard();
    await openRow(root, 'b-oeste');
    root.querySelector<HTMLButtonElement>('[data-dialog-body] [data-action="delete"]')?.click();
    api.failDelete.set('b-oeste', 500);
    await saveNow(root);
    api.failDelete.clear();

    const again = await reload();
    expect(toastText(again)).toContain('b-oeste');
    expect(toastText(again)).toContain('Salve');
  });
});

describe('fila de deletes e trocas durante o save (#619)', () => {
  it('renomeação dupla a→b→a antes e a→c durante o save: o próximo save apaga o a', async () => {
    seed(['a-leste']);
    const root = await mountBoard();
    await openRow(root, 'a-leste');
    // Antes do save: a→b→a. A fila fica com a-leste (de X) e a-leste continua listado.
    type(root, '[data-field="slug"]', 'a-meio');
    type(root, '[data-field="slug"]', 'a-leste');
    type(root, '[data-field="text-body"][data-index="0"]', 'Editado');

    const catalogPut = await startSave(root);
    // Durante o save: a→c.
    type(root, '[data-field="slug"]', 'a-depois');
    await finishSave(root, catalogPut.release);
    // O save em curso grava o a-leste (a listagem gravada ainda o usa) e não o apaga.
    expect(api.casePuts.map((put) => put.slug)).toEqual(['a-leste']);
    expect(api.deletes).toEqual([]);

    // O próximo save grava o a-depois e só então tira o a-leste do bucket, sem deixar órfão.
    expect(await saveNow(root)).toBe(SAVED_TOAST);
    expect(caseText('a-depois')).toBe('Editado');
    expect(api.deletes).toEqual(['a-leste']);
    expect(api.docs.has(DB_DOCUMENT.showcase('a-leste'))).toBe(false);
  });

  it('projeto apagado no modal durante o save: fica para o save seguinte', async () => {
    seed(['a-leste', 'b-oeste']);
    const root = await mountBoard();
    await openRow(root, 'a-leste');
    type(root, '[data-field="text-body"][data-index="0"]', 'Editado');

    const catalogPut = await startSave(root);
    await openRow(root, 'b-oeste');
    root.querySelector<HTMLButtonElement>('[data-dialog-body] [data-action="delete"]')?.click();
    await finishSave(root, catalogPut.release);
    // O save em curso grava a listagem e os cases de antes; o b-oeste continua listado e no R2.
    expect(api.casePuts.map((put) => put.slug)).toEqual(['a-leste', 'b-oeste']);
    expect(api.deletes).toEqual([]);
    expect(caseText('b-oeste')).toBe('Texto de b-oeste');
    expect(saveStatus(root)).toBe('1 alteração não salva');

    expect(await saveNow(root)).toBe(SAVED_TOAST);
    expect(api.deletes).toEqual(['b-oeste']);
  });
});
