import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, type Page, type Route, test } from '@playwright/test';
import { mockCatalogApi } from './fixtures/catalog-mock';
import { UPLOAD_DONE_TIMEOUT } from './fixtures/upload';

/**
 * #461 — estado de salvar dos quadros em tabela (lógica comum em `table-board.ts`): o que muda
 * durante um save em andamento (PUT lento) e a barra do pé depois de um reindex com erro.
 */

const SILENCE = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), '../../../web/tests/e2e/fixtures/silence.mp3')
);

const ok = { status: 200, contentType: 'application/json', body: '{"success":true}' };

/** Uma rota segurada até `release()`. */
function gate() {
  let release = () => {};
  const opened = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { opened, release };
}

type PutCall = { baseVersion: string | undefined; body: unknown };

type Writes = {
  puts: PutCall[];
  reindexes: number;
  deletes: string[];
  uploads: string[];
  prunes: string[];
};

/**
 * Escritas do admin: o PUT do catálogo responde `v-1`, `v-2`… como versão gravada (#93) e espera
 * `hold` (quando houver); o primeiro reindex responde 500 com `failFirstReindex`.
 */
async function mockWrites(
  page: Page,
  pattern: string,
  opts: { hold?: Promise<void>; failFirstReindex?: boolean; holdUpload?: Promise<void> } = {}
): Promise<Writes> {
  const writes: Writes = { puts: [], reindexes: 0, deletes: [], uploads: [], prunes: [] };
  await page.route(pattern, async (route: Route) => {
    const request = route.request();
    if (request.method() !== 'PUT') {
      await route.fallback();
      return;
    }
    writes.puts.push({
      baseVersion: request.headers()['x-base-version'],
      body: request.postDataJSON(),
    });
    const version = `v-${writes.puts.length}`;
    await opts.hold;
    await route.fulfill({ ...ok, body: JSON.stringify({ success: true, version }) });
  });
  await page.route('**/api/db/reindex', async (route) => {
    writes.reindexes += 1;
    await route.fulfill(
      opts.failFirstReindex && writes.reindexes === 1
        ? {
            status: 500,
            contentType: 'application/json',
            body: JSON.stringify({ error: 'catálogo inválido' }),
          }
        : ok
    );
  });
  await page.route('**/api/media/prune', async (route) => {
    const keys = (route.request().postDataJSON() as { keys: string[] }).keys;
    writes.prunes.push(...keys);
    await route.fulfill({
      ...ok,
      body: JSON.stringify({ deleted: keys, kept: [], failed: [] }),
    });
  });
  await page.route('**/api/media?key=*', async (route) => {
    writes.deletes.push(new URL(route.request().url()).searchParams.get('key') || '');
    await route.fulfill(ok);
  });
  await page.route('**/api/media/upload', async (route) => {
    const key = /name="key"\r\n\r\n([^\r]+)/.exec(route.request().postData() || '')?.[1] || '';
    writes.uploads.push(key);
    await opts.holdUpload;
    await route.fulfill({ ...ok, body: JSON.stringify({ success: true, key }) });
  });
  return writes;
}

const saveBtn = (page: Page) => page.locator('[data-action="save"]');
const saveStatus = (page: Page) => page.locator('[data-save-status]');
const toast = (page: Page) => page.locator('[data-toast]');
const SAVED = 'Salvo no R2. O site já mostra a versão nova.';

const BOARDS = [
  { name: 'Acervo', path: '/admin', field: 'date' },
  { name: 'Colagens', path: '/admin/colagens', field: 'title' },
] as const;

async function openBoard(page: Page, path: string) {
  await page.goto(path);
  await expect(page.locator('[data-list] [data-action="select"]').first()).toBeVisible();
}

/** Abre a primeira peça, troca o campo de texto `field` e fecha o modal. */
async function editFirst(page: Page, field: string, value: string) {
  await page.locator('[data-list] [data-action="select"]').first().click();
  await page.locator(`[data-field="${field}"]`).fill(value);
  await page.getByRole('button', { name: 'Concluir' }).click();
}

for (const board of BOARDS) {
  test.describe(`${board.name}: save em andamento e reindex com erro (#461)`, () => {
    test('reindex 500: a barra diz índice pendente, e o retry manda a versão do 1º PUT', async ({
      page,
    }) => {
      await mockCatalogApi(page);
      const writes = await mockWrites(page, '**/api/catalogs/*', { failFirstReindex: true });
      await openBoard(page, board.path);
      await editFirst(page, board.field, 'Editado E2E');

      await saveBtn(page).click();
      await expect(toast(page)).toContainText('não foi atualizado');
      await expect(saveStatus(page)).toHaveText('Lista salva, índice pendente.');
      await expect(saveBtn(page)).toBeEnabled();

      await saveBtn(page).click();
      await expect(toast(page)).toContainText(SAVED);
      await expect(saveStatus(page)).toHaveText('Alterações salvas.');
      expect(writes.puts).toHaveLength(2);
      // O segundo PUT parte do documento que o primeiro gravou (#93).
      expect(writes.puts[1]?.baseVersion).toBe('v-1');
      expect(writes.puts[0]?.baseVersion).not.toBe('v-1');
    });

    test('edição feita durante um PUT lento continua contada', async ({ page }) => {
      await mockCatalogApi(page);
      const put = gate();
      const writes = await mockWrites(page, '**/api/catalogs/*', { hold: put.opened });
      await openBoard(page, board.path);
      await editFirst(page, board.field, 'Antes do save');

      await saveBtn(page).click();
      await expect.poll(() => writes.puts.length).toBe(1);
      await expect(saveBtn(page)).toBeDisabled();
      await editFirst(page, board.field, 'Durante o save');
      put.release();

      await expect(toast(page)).toContainText(SAVED);
      await expect(saveStatus(page)).toHaveText('1 alteração não salva');
      await expect(saveBtn(page)).toBeEnabled();
      expect(JSON.stringify(writes.puts[0]?.body)).not.toContain('Durante o save');
    });

    test('o campo de arquivo fica desligado enquanto o save está em andamento', async ({
      page,
    }) => {
      await mockCatalogApi(page);
      const put = gate();
      const writes = await mockWrites(page, '**/api/catalogs/*', { hold: put.opened });
      await openBoard(page, board.path);
      await editFirst(page, board.field, 'Antes do save');

      await saveBtn(page).click();
      await expect.poll(() => writes.puts.length).toBe(1);
      await page.locator('[data-list] [data-action="select"]').first().click();
      await expect(page.locator('[data-field="file"]')).toBeDisabled();
      put.release();
      await expect(toast(page)).toContainText(SAVED);
      await expect(page.locator('[data-field="file"]')).toBeEnabled();
    });
  });
}

/** 1×1 PNG, só para o `readImageSize` do upload resolver. */
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64'
);

test('Acervo: upload que termina durante o save não sai do bucket (#461)', async ({ page }) => {
  await mockCatalogApi(page);
  const put = gate();
  const upload = gate();
  const writes = await mockWrites(page, '**/api/catalogs/*', {
    hold: put.opened,
    holdUpload: upload.opened,
  });
  await openBoard(page, '/admin');
  await editFirst(page, 'date', '2026');

  await page.locator('[data-list] [data-action="select"]').first().click();
  await page
    .locator('[data-field="file"]')
    .setInputFiles({ name: 'troca.png', mimeType: 'image/png', buffer: TINY_PNG });
  await expect.poll(() => writes.uploads.length).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Concluir' }).click();
  await saveBtn(page).click();
  await expect.poll(() => writes.puts.length).toBe(1);
  upload.release();
  await expect(toast(page)).toContainText('Arquivo enviado', { timeout: UPLOAD_DONE_TIMEOUT });
  put.release();

  await expect.poll(() => writes.reindexes).toBe(1);
  await expect(saveStatus(page)).toHaveText('1 alteração não salva');
  const uploaded = writes.uploads.filter((key) => !key.endsWith('.avif'));
  expect(uploaded.length).toBeGreaterThan(0);
  for (const key of uploaded) {
    expect(writes.prunes).not.toContain(key);
  }
});

test.describe('Branding: save em andamento (#461)', () => {
  test('reindex 500: a barra diz índice pendente', async ({ page }) => {
    await mockCatalogApi(page);
    await mockWrites(page, '**/api/catalogs/*', { failFirstReindex: true });
    await page.route('**/api/showcase/*', (route) =>
      route.fulfill({ ...ok, body: JSON.stringify({ success: true, version: 'case-v' }) })
    );
    await openBoard(page, '/admin/branding');
    await editFirst(page, 'title', 'Editado E2E');

    await saveBtn(page).click();
    await expect(toast(page)).toContainText('não foi atualizado');
    await expect(saveStatus(page)).toHaveText('Lista salva, índice pendente.');
    await expect(saveBtn(page)).toBeEnabled();
  });

  test('edição feita durante um PUT lento continua contada, e o arquivo fica desligado', async ({
    page,
  }) => {
    await mockCatalogApi(page);
    const put = gate();
    const writes = await mockWrites(page, '**/api/catalogs/*', { hold: put.opened });
    await page.route('**/api/showcase/*', (route) =>
      route.fulfill({ ...ok, body: JSON.stringify({ success: true, version: 'case-v' }) })
    );
    await openBoard(page, '/admin/branding');
    await editFirst(page, 'title', 'Antes do save');

    await saveBtn(page).click();
    await expect.poll(() => writes.puts.length).toBe(1);
    await page.locator('[data-list] [data-action="select"]').first().click();
    await expect(page.locator('[data-field="hover-file"]')).toBeDisabled();
    await page.locator('[data-field="title"]').fill('Durante o save');
    await page.getByRole('button', { name: 'Concluir' }).click();
    put.release();

    await expect(toast(page)).toContainText(SAVED);
    await expect(saveStatus(page)).toHaveText('1 alteração não salva');
    expect(JSON.stringify(writes.puts[0]?.body)).not.toContain('Durante o save');
  });
});

/** Duas faixas; a primeira é a que os testes trocam ou tiram. */
const musicFixture = {
  version: 1,
  catalog: 'music',
  mode: 'loop',
  order: ['happy-lullaby', 'kawaii-8bit'],
  items: {
    'happy-lullaby': {
      id: 'happy-lullaby',
      key: 'music/happy-lullaby-abc.mp3',
      ext: 'mp3',
      title: 'Happy Lullaby',
      duration: 39.6,
    },
    'kawaii-8bit': {
      id: 'kawaii-8bit',
      key: 'music/kawaii-8bit-abc.mp3',
      ext: 'mp3',
      title: 'Kawaii 8bit',
      duration: 67.3,
    },
  },
};

async function openMusic(page: Page, opts: Parameters<typeof mockWrites>[2] = {}): Promise<Writes> {
  await page.route('**/api/catalogs/music', async (route) => {
    if (route.request().method() === 'PUT') {
      await route.fallback();
      return;
    }
    await route.fulfill({ ...ok, body: JSON.stringify(musicFixture) });
  });
  await page.route('**/music/*.mp3', (route) =>
    route.fulfill({ status: 200, contentType: 'audio/mpeg', body: SILENCE })
  );
  // Registrada depois: o Playwright tenta primeiro a rota mais recente, que cai no GET acima.
  const writes = await mockWrites(page, '**/api/catalogs/music', opts);
  await page.goto('/admin/music');
  await expect(page.locator('[data-list] tr[data-item]')).toHaveCount(2);
  return writes;
}

const trackDialog = (page: Page) => page.locator('[data-track-dialog]');
const mp3 = (name: string) => ({ name, mimeType: 'audio/mpeg', buffer: SILENCE });

async function openTrack(page: Page, id: string) {
  await page.locator(`[data-item="${id}"] [data-action="select"]`).click();
  await expect(trackDialog(page)).toBeVisible();
}

/** Muda o modo de reprodução: uma alteração para o Salvar ligar. */
async function changeMode(page: Page) {
  await page.locator('select[data-field="mode"]').selectOption('shuffle');
}

test.describe('Música: save em andamento (#461)', () => {
  test('trocar arquivo com o PUT lento não apaga a chave antiga', async ({ page }) => {
    const put = gate();
    const writes = await openMusic(page, { hold: put.opened });
    await changeMode(page);
    await saveBtn(page).click();
    await expect.poll(() => writes.puts.length).toBe(1);

    await expect(page.locator('[data-upload-input]')).toBeDisabled();
    await openTrack(page, 'happy-lullaby');
    const fileInput = trackDialog(page).locator('[data-field="file"]');
    await expect(fileInput).toBeDisabled();
    await page.getByRole('button', { name: 'Concluir' }).click();
    put.release();

    await expect(toast(page)).toContainText(SAVED);
    expect(writes.uploads).toEqual([]);
    expect(writes.deletes).not.toContain('music/happy-lullaby-abc.mp3');
    await expect(page.locator('[data-upload-input]')).toBeEnabled();
  });

  test('tirar faixa com o PUT lento deixa a chave para o próximo save', async ({ page }) => {
    const put = gate();
    const writes = await openMusic(page, { hold: put.opened });
    await changeMode(page);
    await saveBtn(page).click();
    await expect.poll(() => writes.puts.length).toBe(1);

    await openTrack(page, 'happy-lullaby');
    page.once('dialog', (dialog) => void dialog.accept());
    await trackDialog(page).locator('[data-action="delete"]').click();
    await expect(trackDialog(page)).not.toBeVisible();
    put.release();

    await expect(toast(page)).toContainText(SAVED);
    // O manifesto gravado ainda usa a faixa: o arquivo fica no bucket por enquanto.
    expect(writes.deletes).toEqual([]);
    await expect(saveStatus(page)).toHaveText('1 alteração não salva');

    await saveBtn(page).click();
    await expect.poll(() => writes.deletes).toEqual(['music/happy-lullaby-abc.mp3']);
    expect(writes.puts).toHaveLength(2);
    expect(JSON.stringify(writes.puts[1]?.body)).not.toContain('happy-lullaby');
  });

  test('tirar faixa durante o envio do Trocar arquivo apaga a chave original e a enviada', async ({
    page,
  }) => {
    const upload = gate();
    const writes = await openMusic(page, { holdUpload: upload.opened });
    await openTrack(page, 'happy-lullaby');
    await trackDialog(page).locator('[data-field="file"]').setInputFiles(mp3('nova.mp3'));
    await expect.poll(() => writes.uploads.length).toBe(1);

    page.once('dialog', (dialog) => void dialog.accept());
    await trackDialog(page).locator('[data-action="delete"]').click();
    await expect(trackDialog(page)).not.toBeVisible();
    upload.release();
    await expect(saveBtn(page)).toBeEnabled();

    await saveBtn(page).click();
    await expect(toast(page)).toContainText(SAVED);
    const uploaded = writes.uploads[0] ?? '';
    expect(uploaded).not.toBe('');
    expect([...writes.deletes].sort()).toEqual(['music/happy-lullaby-abc.mp3', uploaded].sort());
    expect(JSON.stringify(writes.puts[0]?.body)).not.toContain('happy-lullaby');
  });
});
