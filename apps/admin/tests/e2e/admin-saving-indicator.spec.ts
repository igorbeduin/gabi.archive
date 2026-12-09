import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, type Locator, type Page, test } from '@playwright/test';
import { SAVING_LABEL, SAVING_STATUS, UPLOADING_LABEL } from '../../src/lib/data-table';
import { mockCatalogApi } from './fixtures/catalog-mock';
import { getOnly, TINY_PNG } from './fixtures/read-route';
import { UPLOAD_DONE_TIMEOUT } from './fixtures/upload';

/**
 * #794 — "Salvando…" na tela: do clique até o toast do resultado, o Salvar diz "Salvando…" com o
 * indicador, a barra do pé diz "Salvando no R2…", a região que salva leva `aria-busy` e o início é
 * anunciado pela região viva do toast (a do quadro ou, com o modal aberto, a do `AdminDialog`). O
 * mesmo vale para o envio de arquivo ("Enviando…" junto do campo) e para a Limpeza ("Buscando…",
 * "Apagando…"). Cada escrita fica segurada (`gate`) para o estado intermediário ficar observável.
 */

const SILENCE = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), '../../../web/tests/e2e/fixtures/silence.mp3')
);

const SAVED = 'Salvo no R2. O site já mostra a versão nova.';
const json = (body: unknown) => ({
  status: 200,
  contentType: 'application/json',
  body: JSON.stringify(body),
});

/** Uma rota segurada até `release()`. */
function gate() {
  let release = () => {};
  const opened = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { opened, release };
}

/** Escritas do admin respondidas em memória; o PUT do catálogo e o envio esperam `hold`. */
async function mockWrites(
  page: Page,
  opts: { holdPut?: Promise<void>; holdUpload?: Promise<void> } = {}
): Promise<{ puts: number; uploads: number }> {
  const calls = { puts: 0, uploads: 0 };
  await page.route('**/api/catalogs/*', async (route) => {
    if (route.request().method() !== 'PUT') {
      await route.fallback();
      return;
    }
    calls.puts += 1;
    await opts.holdPut;
    await route.fulfill(json({ success: true, version: `v-${calls.puts}` }));
  });
  await page.route('**/api/showcase/*', async (route) => {
    if (route.request().method() !== 'PUT') {
      await route.fallback();
      return;
    }
    await route.fulfill(json({ success: true, version: 'case-v' }));
  });
  await page.route('**/api/db/reindex', (route) => route.fulfill(json({ success: true })));
  await page.route('**/api/media/prune', async (route) => {
    const keys = (route.request().postDataJSON() as { keys: string[] }).keys;
    await route.fulfill(json({ deleted: keys, kept: [], failed: [] }));
  });
  await page.route('**/api/media?key=*', (route) => route.fulfill(json({ success: true })));
  await page.route('**/api/media/upload', async (route) => {
    calls.uploads += 1;
    const key = /name="key"\r\n\r\n([^\r]+)/.exec(route.request().postData() || '')?.[1] || '';
    await opts.holdUpload;
    await route.fulfill(json({ success: true, key }));
  });
  return calls;
}

const musicFixture = {
  version: 1,
  catalog: 'music',
  mode: 'loop',
  order: ['happy-lullaby'],
  items: {
    'happy-lullaby': {
      id: 'happy-lullaby',
      key: 'music/happy-lullaby-abc.mp3',
      ext: 'mp3',
      title: 'Happy Lullaby',
      duration: 39.6,
    },
  },
};

async function mockMusic(page: Page) {
  await page.route(
    '**/api/catalogs/music',
    getOnly((route) => route.fulfill(json(musicFixture)))
  );
  await page.route(
    '**/music/*.mp3',
    getOnly((route) => route.fulfill({ status: 200, contentType: 'audio/mpeg', body: SILENCE }))
  );
}

const site = JSON.parse(
  readFileSync(new URL('../../../../packages/catalog/db/site.json', import.meta.url), 'utf8')
);

async function mockSite(page: Page, hold: Promise<void>) {
  await page.route('**/api/config/site', async (route) => {
    if (route.request().method() === 'PUT') {
      await hold;
      await route.fulfill(json({ success: true, version: 'site-v' }));
      return;
    }
    await route.fulfill(json(site));
  });
}

const saveBtn = (page: Page) => page.locator('[data-action="save"]');
const saveStatus = (page: Page) => page.locator('[data-save-status]');
const toast = (page: Page) => page.locator('[data-toast]');
const boardLive = (page: Page) => page.locator('[data-toast-live="board"]');

/** Abre a primeira linha, troca o campo `field` e fecha o modal: uma alteração para salvar. */
async function editFirstRow(page: Page, field: string) {
  await expect(page.locator('[data-list] [data-action="select"]').first()).toBeVisible();
  await page.locator('[data-list] [data-action="select"]').first().click();
  await page.locator(`[data-field="${field}"]`).fill('Editado no E2E');
  await page.getByRole('button', { name: 'Concluir' }).click();
}

type SaveCase = {
  name: string;
  path: string;
  setup: (page: Page, hold: Promise<void>) => Promise<unknown>;
  edit: (page: Page) => Promise<void>;
};

const SAVE_CASES: SaveCase[] = [
  {
    name: 'Acervo',
    path: '/admin',
    setup: async (page, hold) => {
      await mockCatalogApi(page);
      await mockWrites(page, { holdPut: hold });
    },
    edit: (page) => editFirstRow(page, 'date'),
  },
  {
    name: 'Colagens',
    path: '/admin/colagens',
    setup: async (page, hold) => {
      await mockCatalogApi(page);
      await mockWrites(page, { holdPut: hold });
    },
    edit: (page) => editFirstRow(page, 'title'),
  },
  {
    name: 'Branding',
    path: '/admin/branding',
    setup: async (page, hold) => {
      await mockCatalogApi(page);
      await mockWrites(page, { holdPut: hold });
    },
    edit: (page) => editFirstRow(page, 'title'),
  },
  {
    name: 'Trabalhos',
    path: '/admin/trabalhos',
    setup: async (page, hold) => {
      await mockCatalogApi(page);
      await mockWrites(page, { holdPut: hold });
    },
    edit: (page) => editFirstRow(page, 'title'),
  },
  {
    name: 'Música',
    path: '/admin/music',
    setup: async (page, hold) => {
      await mockMusic(page);
      await mockWrites(page, { holdPut: hold });
    },
    edit: async (page) => {
      await expect(page.locator('[data-list] tr[data-item]')).toHaveCount(1);
      await page.locator('select[data-field="mode"]').selectOption('shuffle');
    },
  },
  {
    name: 'Sobre e contato',
    path: '/admin/site',
    setup: (page, hold) => mockSite(page, hold),
    edit: (page) => page.locator('[data-field="about.footer.role"]').fill('Designer E2E'),
  },
];

for (const board of SAVE_CASES) {
  test(`${board.name}: o Salvar e a barra dizem "Salvando…" até o toast do resultado (#794)`, async ({
    page,
  }) => {
    const put = gate();
    await board.setup(page, put.opened);
    await page.goto(board.path);
    await board.edit(page);
    await expect(saveBtn(page)).toBeEnabled();

    await saveBtn(page).click();
    await expect(saveBtn(page)).toHaveText(SAVING_LABEL);
    await expect(saveBtn(page)).toHaveAttribute('aria-busy', 'true');
    await expect(saveBtn(page).locator('.busy-spinner')).toBeVisible();
    await expect(saveStatus(page)).toHaveText(SAVING_STATUS);
    await expect(saveStatus(page)).toHaveAttribute('aria-busy', 'true');
    // O início é anunciado pela região viva que já existe (#579), sem região nova.
    await expect(boardLive(page)).toHaveText(SAVING_LABEL);

    put.release();
    await expect(toast(page)).toContainText(SAVED);
    await expect(saveBtn(page)).toHaveText('Salvar');
    await expect(saveBtn(page)).not.toHaveAttribute('aria-busy', /.*/);
    await expect(saveStatus(page)).toHaveText('Alterações salvas.');
    await expect(saveStatus(page)).not.toHaveAttribute('aria-busy', /.*/);
  });
}

test('Acervo: com erro no save, o "Salvando…" sai junto com o toast do erro (#794)', async ({
  page,
}) => {
  await mockCatalogApi(page);
  const put = gate();
  await page.route('**/api/catalogs/*', async (route) => {
    if (route.request().method() !== 'PUT') {
      await route.fallback();
      return;
    }
    await put.opened;
    await route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"x"}' });
  });
  await page.goto('/admin');
  await editFirstRow(page, 'date');

  await saveBtn(page).click();
  await expect(saveBtn(page)).toHaveText(SAVING_LABEL);
  put.release();
  await expect(toast(page)).toHaveAttribute('data-state', 'error');
  await expect(saveBtn(page)).toHaveText('Salvar 1 alteração');
  await expect(saveStatus(page)).toHaveText('1 alteração não salva');
});

/** O rótulo do campo de arquivo e o indicador dentro dele. */
function uploadParts(field: Locator) {
  const label = field.locator('xpath=ancestor::label[1]');
  return { label, note: label.locator('[data-upload-busy]') };
}

type UploadCase = {
  name: string;
  path: string;
  /** Prepara a tela e devolve o campo de arquivo e a região viva que fala durante o envio. */
  open: (page: Page) => Promise<{ field: Locator; live: Locator }>;
  file: { name: string; mimeType: string; buffer: Buffer };
  done: string;
};

const png = { name: 'troca.png', mimeType: 'image/png', buffer: TINY_PNG };

/** Abre a primeira linha do quadro: o envio acontece no modal, que tem a própria região viva. */
async function openFirstInDialog(page: Page, field: string) {
  await expect(page.locator('[data-list] [data-action="select"]').first()).toBeVisible();
  await page.locator('[data-list] [data-action="select"]').first().click();
  const dialog = page.locator('dialog[open]');
  return {
    field: dialog.locator(`[data-field="${field}"]`),
    live: dialog.locator('[data-toast-live="dialog"]'),
  };
}

const UPLOAD_CASES: UploadCase[] = [
  {
    name: 'Acervo',
    path: '/admin',
    open: (page) => openFirstInDialog(page, 'file'),
    file: png,
    done: 'Arquivo enviado.',
  },
  {
    name: 'Colagens',
    path: '/admin/colagens',
    open: (page) => openFirstInDialog(page, 'file'),
    file: png,
    done: 'Arquivo enviado.',
  },
  {
    name: 'Branding',
    path: '/admin/branding',
    open: (page) => openFirstInDialog(page, 'hover-file'),
    file: png,
    done: 'Hover enviado.',
  },
  {
    name: 'Música',
    path: '/admin/music',
    open: async (page) => {
      await expect(page.locator('[data-list] tr[data-item]')).toHaveCount(1);
      return { field: page.locator('[data-upload-input]'), live: boardLive(page) };
    },
    file: { name: 'nova-faixa.mp3', mimeType: 'audio/mpeg', buffer: SILENCE },
    done: 'Faixa enviada.',
  },
];

for (const board of UPLOAD_CASES) {
  test(`${board.name}: "Enviando…" junto do campo do início ao fim do envio (#794)`, async ({
    page,
  }) => {
    const upload = gate();
    if (board.name === 'Música') {
      await mockMusic(page);
    } else {
      await mockCatalogApi(page);
    }
    const calls = await mockWrites(page, { holdUpload: upload.opened });
    await page.goto(board.path);
    const { field, live } = await board.open(page);
    const { label, note } = uploadParts(field);

    await field.setInputFiles(board.file);
    await expect.poll(() => calls.uploads).toBeGreaterThan(0);
    await expect(note).toHaveText(UPLOADING_LABEL);
    await expect(note.locator('.busy-spinner')).toBeVisible();
    await expect(label).toHaveAttribute('aria-busy', 'true');
    await expect(live).toHaveText(`Enviando ${board.file.name}…`);

    upload.release();
    await expect(toast(page)).toContainText(board.done, { timeout: UPLOAD_DONE_TIMEOUT });
    await expect(page.locator('[data-upload-busy]')).toHaveCount(0);
    await expect(page.locator('label[aria-busy]')).toHaveCount(0);
  });
}

test('Limpeza: "Buscando…" e "Apagando…" no botão em uso (#794)', async ({ page }) => {
  const orphans = ['archive/velho.jpg'];
  const scan = gate();
  const prune = gate();
  await page.route(
    '**/api/media/orphans',
    getOnly(async (route) => {
      await scan.opened;
      await route.fulfill(json({ orphans }));
    })
  );
  await page.route('**/api/media/prune', async (route) => {
    await prune.opened;
    const keys = (route.request().postDataJSON() as { keys: string[] }).keys;
    await route.fulfill(json({ deleted: keys, kept: [], failed: [] }));
  });
  await page.goto('/admin/limpeza');
  const scanBtn = page.locator('[data-action="scan"]');
  const pruneBtn = page.locator('[data-action="prune"]');

  await scanBtn.click();
  await expect(scanBtn).toHaveText('Buscando…');
  await expect(scanBtn).toHaveAttribute('aria-busy', 'true');
  await expect(boardLive(page)).toHaveText('Buscando…');
  scan.release();
  await expect(scanBtn).toHaveText('Procurar órfãos');
  await expect(scanBtn).not.toHaveAttribute('aria-busy', /.*/);

  page.once('dialog', (dialog) => void dialog.accept());
  await pruneBtn.click();
  await expect(pruneBtn).toHaveText('Apagando…');
  await expect(pruneBtn).toHaveAttribute('aria-busy', 'true');
  await expect(boardLive(page)).toHaveText('Apagando…');
  prune.release();
  await expect(toast(page)).toContainText('1 apagado(s).');
  await expect(pruneBtn).toHaveText('Apagar');
  await expect(pruneBtn).not.toHaveAttribute('aria-busy', /.*/);
});

test.describe('movimento do indicador (#794)', () => {
  for (const reducedMotion of ['no-preference', 'reduce'] as const) {
    test(`prefers-reduced-motion: ${reducedMotion}`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion });
      const put = gate();
      await mockCatalogApi(page);
      await mockWrites(page, { holdPut: put.opened });
      await page.goto('/admin');
      await editFirstRow(page, 'date');
      await saveBtn(page).click();
      const spinner = saveBtn(page).locator('.busy-spinner');
      await expect(spinner).toBeVisible();
      const animation = await spinner.evaluate((el) => getComputedStyle(el).animationName);
      // Com movimento reduzido nada gira: o texto "Salvando…" basta.
      if (reducedMotion === 'reduce') {
        expect(animation).toBe('none');
      } else {
        expect(animation).not.toBe('none');
      }
      put.release();
      await expect(toast(page)).toContainText(SAVED);
    });
  }
});

/** Canto de cima à esquerda de `locator`, para conferir que nada andou. */
async function corner(locator: Locator) {
  const box = await locator.boundingBox();
  return box ? { x: Math.round(box.x), y: Math.round(box.y) } : null;
}

test('Acervo: o estado ocupado não desloca os vizinhos (#794)', async ({ page }) => {
  const put = gate();
  const upload = gate();
  await mockCatalogApi(page);
  const calls = await mockWrites(page, { holdPut: put.opened, holdUpload: upload.opened });
  await page.goto('/admin');
  await editFirstRow(page, 'date');

  // O Salvar fica com a largura de antes: "Nova peça" e a busca não andam.
  const newPiece = page.getByRole('button', { name: 'Nova peça' });
  const before = await corner(newPiece);
  const width = (await saveBtn(page).boundingBox())?.width;
  await saveBtn(page).click();
  await expect(saveBtn(page)).toHaveText(SAVING_LABEL);
  expect(await corner(newPiece)).toEqual(before);
  expect((await saveBtn(page).boundingBox())?.width).toBeCloseTo(width ?? 0, 0);
  put.release();
  await expect(toast(page)).toContainText(SAVED);

  // No modal, "Enviando…" entra na linha do rótulo: o campo de baixo não anda.
  const { field } = await openFirstInDialog(page, 'file');
  const title = page.locator('dialog[open] [data-field="title"]');
  const titleBefore = await corner(title);
  await field.setInputFiles(png);
  await expect.poll(() => calls.uploads).toBeGreaterThan(0);
  await expect(uploadParts(field).note).toHaveText(UPLOADING_LABEL);
  expect(await corner(title)).toEqual(titleBefore);
  upload.release();
  await expect(toast(page)).toContainText('Arquivo enviado.', { timeout: UPLOAD_DONE_TIMEOUT });
});

test('Música: "Enviando…" no lugar do texto de "Enviar faixa", sem deslocar o seletor (#794)', async ({
  page,
}) => {
  const upload = gate();
  await mockMusic(page);
  const calls = await mockWrites(page, { holdUpload: upload.opened });
  await page.goto('/admin/music');
  await expect(page.locator('[data-list] tr[data-item]')).toHaveCount(1);
  const mode = page.locator('select[data-field="mode"]');
  const before = await corner(mode);
  await page
    .locator('[data-upload-input]')
    .setInputFiles({ name: 'nova-faixa.mp3', mimeType: 'audio/mpeg', buffer: SILENCE });
  await expect.poll(() => calls.uploads).toBeGreaterThan(0);
  await expect(page.locator('label.board__upload')).toHaveText(UPLOADING_LABEL);
  expect(await corner(mode)).toEqual(before);
  upload.release();
  await expect(toast(page)).toContainText('Faixa enviada.', { timeout: UPLOAD_DONE_TIMEOUT });
  await expect(page.locator('label.board__upload')).toHaveText('Enviar faixa');
});
