// @vitest-environment jsdom
import { DB_DOCUMENT, type DirectoryManifest, type ShowcaseCase } from '@gabi/catalog';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountDirectoryBoard } from '../../src/lib/directory-board';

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
  deletes: [] as string[],
  /** Segura o próximo PUT da listagem até o teste liberar. */
  holdCatalog: null as Promise<void> | null,
}));

vi.mock('../../src/lib/admin-api', async (importActual) => {
  const actual = await importActual<typeof import('../../src/lib/admin-api')>();
  return {
    ...actual,
    fetchCatalogFromR2: vi.fn(async (name: string) => {
      const doc = api.docs.get(`catalogs/${name}.json`);
      if (doc === undefined) {
        throw new actual.AdminApiError('404', 404);
      }
      return structuredClone(doc);
    }),
    fetchShowcaseFromR2: vi.fn(async () => null),
    assertUnchanged: vi.fn(async () => {}),
    putCatalog: vi.fn(async () => {
      const hold = api.holdCatalog;
      api.holdCatalog = null;
      await hold;
      return 'catalog-v2';
    }),
    putShowcase: vi.fn(async (slug: string, showcase: ShowcaseCase) => {
      api.casePuts.push({ slug, body: JSON.parse(JSON.stringify(showcase)) });
      return `case-v${api.casePuts.length}`;
    }),
    deleteShowcase: vi.fn(async (slug: string) => {
      api.deletes.push(slug);
    }),
    reindexDatabase: vi.fn(async () => ({ projects: 1 })),
    pruneMedia: vi.fn(async () => ({ deleted: [], kept: [], failed: [] })),
  };
});

vi.mock('@gabi/catalog/fetch', () => ({
  httpDbReader: () => async (path: string) => structuredClone(api.docs.get(path) ?? null),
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
  api.holdCatalog = null;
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
