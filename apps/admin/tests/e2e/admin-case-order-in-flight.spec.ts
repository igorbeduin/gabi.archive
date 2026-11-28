import { expect, type Page, test } from '@playwright/test';
import { mockCatalogApi } from './fixtures/catalog-mock';
import { getOnly } from './fixtures/read-route';

/**
 * #415 — regressão da #461 no case de Trabalhos: o save grava todos os cases da lista, e um PUT
 * lento deixa o case aberto ser editado com o save em andamento. O save grava as cópias tiradas
 * junto com a da listagem (#491): o texto novo fica de fora dele. A ordem que a "Página do
 * projeto" mostra tem de acabar gravada: o Salvar continua ligado e o save seguinte manda essa
 * ordem.
 */

const ok = { status: 200, contentType: 'application/json', body: '{"success":true}' };
const SAVED = 'Salvo no R2. O site já mostra a versão nova.';
const TEXT = 'Texto do case (#415)';

/** Djs Gostosas com três imagens, como no dia da issue. */
const djsCase = {
  title: 'Djs Gostosas',
  slug: 'djs-gostosas',
  category: 'trabalhos',
  media: ['djs-1.jpg', 'djs-2.jpg', 'djs-3.jpg'].map((name) => ({
    type: 'image',
    src: `showcase/${name}`,
    width: 800,
    height: 800,
  })),
  videoPreview: 'hover/djs-gostosas.jpg',
};

type SavedMedia = { type: string; src?: string; text?: string | { pt?: string } };
type CasePut = { slug: string; body: { media: SavedMedia[] } };

/** Uma rota segurada até `release()`. */
function gate() {
  let release = () => {};
  const opened = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { opened, release };
}

/**
 * Escritas do save de Trabalhos: guarda o corpo de cada PUT de case e segura o primeiro PUT dos
 * slugs em `holds` até o teste liberar.
 */
async function mockWrites(page: Page, holds: Map<string, Promise<void>>) {
  const writes = { cases: [] as CasePut[], reindexes: 0 };
  await page.route('**/api/showcase/*', async (route) => {
    const request = route.request();
    if (request.method() !== 'PUT') {
      await route.fallback();
      return;
    }
    const slug = decodeURIComponent(new URL(request.url()).pathname.split('/').pop() ?? '');
    writes.cases.push({ slug, body: request.postDataJSON() });
    const hold = holds.get(slug);
    holds.delete(slug);
    await hold;
    await route.fulfill({ ...ok, body: JSON.stringify({ success: true, version: `v-${slug}` }) });
  });
  await page.route('**/api/catalogs/*', async (route) => {
    if (route.request().method() === 'PUT') {
      await route.fulfill(ok);
      return;
    }
    await route.fallback();
  });
  await page.route('**/api/db/reindex', async (route) => {
    writes.reindexes += 1;
    await route.fulfill(ok);
  });
  await page.route('**/api/media/prune', (route) =>
    route.fulfill({ ...ok, body: JSON.stringify({ deleted: [], kept: [], failed: [] }) })
  );
  return writes;
}

const saveBtn = (page: Page) => page.locator('[data-action="save"]');
const saveStatus = (page: Page) => page.locator('[data-save-status]');
const rows = (page: Page) => page.locator('[data-media-list] [data-media-index]');

async function openCase(page: Page, title: string, count: number) {
  await page
    .locator('[data-list] tr[data-item]', { hasText: title })
    .locator('[data-action="select"]')
    .click();
  await expect(rows(page)).toHaveCount(count);
}

/** "Adicionar texto" (entra no fim) e escreve o texto do bloco. */
async function addText(page: Page, body: string, count: number) {
  await page.locator('[data-action="add-text"]').click();
  await page.locator(`[data-field="text-body"][data-index="${count}"]`).fill(body);
}

async function moveTextUpTo(page: Page, from: number, to: number) {
  for (let index = from; index > to; index -= 1) {
    await page.locator(`[data-action="move-media-up"][data-index="${index}"]`).click();
    await expect(page.locator(`[data-media-index="${index - 1}"][data-media-text]`)).toBeVisible();
  }
}

/** A ordem da "Página do projeto": o nome do arquivo de cada mídia, `text:<PT>` de cada texto. */
function inspectorOrder(page: Page): Promise<string[]> {
  return rows(page).evaluateAll((items) =>
    items.map((row) =>
      row.hasAttribute('data-media-text')
        ? `text:${row.querySelector<HTMLTextAreaElement>('[data-field="text-body"]')?.value ?? ''}`
        : (row.querySelector(':scope > .edit-form__hint')?.textContent ?? '')
    )
  );
}

/** A mesma ordem lida do documento enviado no PUT. */
function savedOrder(put: CasePut | undefined): string[] {
  return (put?.body.media ?? []).map((item) =>
    item.type === 'text'
      ? `text:${typeof item.text === 'string' ? item.text : (item.text?.pt ?? '')}`
      : (item.src?.split('/').pop() ?? '')
  );
}

const lastPut = (cases: CasePut[], slug: string) => cases.filter((put) => put.slug === slug).at(-1);

test('Trabalhos: ordem dos blocos editada durante um PUT lento é a que fica gravada (#415)', async ({
  page,
}) => {
  await mockCatalogApi(page);
  const firstCase = gate();
  const djsPut = gate();
  const holds = new Map([
    ['fylhas-do-dragao', firstCase.opened],
    ['djs-gostosas', djsPut.opened],
  ]);
  const writes = await mockWrites(page, holds);
  // O R2 do Djs Gostosas: o fixture até o primeiro PUT, depois o último documento gravado.
  // Registrada depois do mock: o Playwright tenta primeiro a rota mais recente.
  await page.route(
    '**/catalogs/showcase/djs-gostosas.json*',
    getOnly((route) =>
      route.fulfill({
        ...ok,
        body: JSON.stringify(lastPut(writes.cases, 'djs-gostosas')?.body ?? djsCase),
      })
    )
  );
  await page.goto('/admin/trabalhos');

  // 1. A Leste ganha um texto na 2ª posição e é salvo; o PUT do primeiro case da lista fica lento.
  await openCase(page, 'A Leste', 4);
  await addText(page, 'Texto de A Leste', 4);
  await moveTextUpTo(page, 4, 1);
  await page.getByRole('button', { name: 'Concluir' }).click();
  await saveBtn(page).click();
  await expect.poll(() => writes.cases.map((put) => put.slug)).toEqual(['fylhas-do-dragao']);

  // 2. Com o save em andamento, Djs Gostosas ganha um texto (no fim). O PUT do case sai sem ele
  // (#491), e o texto sobe até a 2ª posição enquanto o PUT ainda não respondeu.
  await openCase(page, 'Djs Gostosas', 3);
  await addText(page, TEXT, 3);
  firstCase.release();
  await expect.poll(() => lastPut(writes.cases, 'djs-gostosas')).toBeDefined();
  await moveTextUpTo(page, 3, 1);
  const shown = ['djs-1.jpg', `text:${TEXT}`, 'djs-2.jpg', 'djs-3.jpg'];
  expect(await inspectorOrder(page)).toEqual(shown);
  djsPut.release();
  await expect.poll(() => writes.reindexes).toBe(1);
  await expect(page.locator('[data-toast]')).toContainText(SAVED);

  // O primeiro save gravou o case como estava quando o Salvar foi clicado (#491): o texto ainda
  // falta gravar.
  expect(savedOrder(lastPut(writes.cases, 'djs-gostosas'))).toEqual([
    'djs-1.jpg',
    'djs-2.jpg',
    'djs-3.jpg',
  ]);
  await expect(
    saveBtn(page),
    'a ordem mostrada no inspector ainda não foi gravada: o Salvar tem de continuar ligado'
  ).toBeEnabled();
  await expect(saveStatus(page)).toHaveText('1 alteração não salva');

  // 3. O save seguinte manda a ordem que o inspector mostra.
  await page.getByRole('button', { name: 'Concluir' }).click();
  await saveBtn(page).click();
  await expect.poll(() => writes.reindexes).toBe(2);
  expect(savedOrder(lastPut(writes.cases, 'djs-gostosas'))).toEqual(shown);
  await expect(saveStatus(page)).toHaveText('Alterações salvas.');
  await expect(saveBtn(page)).toBeDisabled();

  // Reaberto depois do save (com o case do R2), o inspector mostra a ordem gravada.
  const reread = page.waitForResponse(
    (r) =>
      r.url().includes('/catalogs/showcase/djs-gostosas.json') && r.request().method() === 'GET'
  );
  await openCase(page, 'Djs Gostosas', 4);
  await reread;
  expect(await inspectorOrder(page)).toEqual(savedOrder(lastPut(writes.cases, 'djs-gostosas')));
});
