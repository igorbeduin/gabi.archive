import { expect, type Page, test } from '@playwright/test';
import { mockCatalogApi } from './fixtures/catalog-mock';
import { fulfillTinyImage, TINY_PNG } from './fixtures/read-route';
import { UPLOAD_DONE_TIMEOUT } from './fixtures/upload';

/**
 * #381 — guia "Publicar um trabalho novo" em Trabalhos e Branding, no cartão dos Guias da #380:
 * Novo projeto, fundo de hover, título, slug, a página do projeto (opcional, com "Pular"), salvar
 * e "Ver no site". Upload, save e reindex respondem com o mock (sem R2).
 */

const guidesBtn = (page: Page) => page.locator('[data-guide-button]');
const card = (page: Page) => page.locator('[data-guide-card]');
const status = (page: Page) => card(page).locator('[data-guide-status]');
const dialog = (page: Page) => page.locator('[data-project-dialog]');
const dialogLive = (page: Page) => page.locator('[data-guide-live-dialog]');
const saveBtn = (page: Page) => page.locator('[data-action="save"]');
const PINK_RING = 'rgb(232, 82, 138) 0px 0px 0px 3px';

/** Os controles do passo têm o anel rosa, e nenhum outro tem. */
async function expectTarget(page: Page, selector: string) {
  const target = page.locator(selector);
  const count = await target.count();
  expect(count).toBeGreaterThan(0);
  for (let i = 0; i < count; i += 1) {
    await expect(target.nth(i)).toHaveClass(/is-guide-target/);
  }
  await expect(page.locator('.is-guide-target')).toHaveCount(count);
  expect(await target.first().evaluate((el) => getComputedStyle(el).boxShadow)).toContain(
    PINK_RING
  );
}

type Saved = { catalogs: { order: string[]; items: Record<string, unknown> }[]; cases: string[] };

async function openBoard(page: Page, path: string): Promise<Saved> {
  await mockCatalogApi(page);
  await page.route(/\/hover\/[^/?#]+\.(avif|webp|jpg|png)(\?.*)?$/, fulfillTinyImage);
  const ok = { status: 200, contentType: 'application/json', body: '{"success":true}' };
  const saved: Saved = { catalogs: [], cases: [] };
  await page.route('**/api/media/upload', (route) => route.fulfill(ok));
  await page.route('**/api/db/reindex', (route) => route.fulfill(ok));
  await page.route('**/api/media/prune', async (route) => {
    const keys = (route.request().postDataJSON() as { keys: string[] }).keys;
    await route.fulfill({ ...ok, body: JSON.stringify({ deleted: keys, kept: [], failed: [] }) });
  });
  await page.route('**/api/catalogs/*', async (route) => {
    if (route.request().method() !== 'PUT') {
      await route.fallback();
      return;
    }
    saved.catalogs.push(route.request().postDataJSON());
    await route.fulfill({ ...ok, body: '{"success":true,"version":"v-1"}' });
  });
  await page.route('**/api/showcase/*', async (route) => {
    if (route.request().method() !== 'PUT') {
      await route.fallback();
      return;
    }
    saved.cases.push(
      decodeURIComponent(new URL(route.request().url()).pathname.split('/').pop() ?? '')
    );
    await route.fulfill({ ...ok, body: '{"success":true,"version":"v-1"}' });
  });
  await page.goto(path);
  await expect(page.locator('[data-list] tr[data-item]').first()).toBeVisible();
  return saved;
}

/** Começa o guia pelo botão do menu (a lista tem uma tarefa só). */
async function startGuide(page: Page) {
  await guidesBtn(page).click();
  await expect(card(page).locator('[data-guide-action="start"]')).toHaveCount(1);
  await card(page)
    .getByRole('button', { name: /^Publicar um trabalho novo/ })
    .click();
  await expect(status(page)).toHaveText('Passo 1 de 7');
  await expectTarget(page, '[data-action="new"]');
}

/** Novo projeto → fundo de hover → título → slug: o guia chega ao passo opcional da página. */
async function newProjectWithHoverAndTitle(page: Page, title: string, slug: string) {
  await page.getByRole('button', { name: 'Novo projeto' }).click();
  await expect(dialog(page)).toBeVisible();
  await expect(status(page)).toHaveText('Passo 2 de 7');
  await expect(dialogLive(page)).toHaveText(
    'Passo 2 de 7: Envie o fundo de hover na janela do projeto'
  );
  await expectTarget(page, '[data-dialog-body] label:has(> [data-field="hover-file"])');

  await dialog(page)
    .locator('[data-field="hover-file"]')
    .setInputFiles({ name: 'hover.png', mimeType: 'image/png', buffer: TINY_PNG });
  await expect(page.locator('[data-toast]')).toContainText('Hover enviado', {
    timeout: UPLOAD_DONE_TIMEOUT,
  });
  await expect(status(page)).toHaveText('Passo 3 de 7');
  await expectTarget(page, '[data-dialog-body] [data-field="title"]');

  await dialog(page).locator('[data-field="title"]').fill(title);
  // Depois do hover, o slug não acompanha o título: o gerado (`projeto-…`) não conta.
  await expect(status(page)).toHaveText('Passo 4 de 7');
  await expectTarget(page, '[data-dialog-body] [data-field="slug"]');
  await expect(dialog(page).locator('[data-field="slug"]')).toHaveValue(/^projeto-/);
  await dialog(page).locator('[data-field="slug"]').fill(slug);
  await expect(status(page)).toHaveText('Passo 5 de 7');
  await expectTarget(
    page,
    '[data-dialog-body] label:has(> [data-action="add-media"]), [data-dialog-body] [data-action="add-text"]'
  );
}

test.describe('Admin guia "Publicar um trabalho novo" (#381)', () => {
  test('Trabalhos: Novo, hover, título, Pular, salvar e Ver no site', async ({ page }) => {
    const saved = await openBoard(page, '/admin/trabalhos');
    await startGuide(page);
    await newProjectWithHoverAndTitle(page, 'Zine do guia', 'zine-do-guia');

    // O "Pular" fica no cartão, que só vale com o modal fechado.
    await dialog(page).getByRole('button', { name: 'Concluir' }).click();
    await expect(dialog(page)).toBeHidden();
    await card(page).getByRole('button', { name: 'Pular' }).click();
    await expect(status(page)).toHaveText('Passo 6 de 7');
    await expectTarget(page, '[data-action="save"]');

    await saveBtn(page).click();
    await expect(status(page)).toHaveText('Passo 7 de 7');
    expect(saved.catalogs).toHaveLength(1);
    const [catalog] = saved.catalogs;
    const item = catalog?.items[catalog.order[0] ?? ''] as { title: string; slug: string };
    expect(item).toMatchObject({ title: 'Zine do guia', slug: 'zine-do-guia' });
    expect(saved.cases).toContain('zine-do-guia');

    // "Ver no site" fica na janela do projeto: o cartão oferece reabri-la.
    await expect(page.locator('.is-guide-target')).toHaveCount(0);
    await card(page).getByRole('button', { name: 'Voltar para o projeto novo' }).click();
    await expect(dialog(page)).toBeVisible();
    await expectTarget(page, '[data-dialog-body] [data-public-link]');
    const link = dialog(page).locator('[data-public-link]');
    await expect(link).toHaveAttribute('target', '_blank');
    const popup = page.waitForEvent('popup');
    await link.click();
    await (await popup).close();

    await expect(status(page)).toHaveText('Pronto.');
    await expect(card(page).locator('.guide__done')).toHaveText(
      'Pronto. O projeto novo está salvo e no site.'
    );
    await expect(page.locator('.is-guide-target')).toHaveCount(0);
  });

  test('Branding: um texto da página conta o passo opcional, sem Pular', async ({ page }) => {
    const saved = await openBoard(page, '/admin/branding');
    await startGuide(page);
    await newProjectWithHoverAndTitle(page, 'Marca do guia', 'marca-do-guia');

    await dialog(page).locator('[data-action="add-text"]').click();
    await dialog(page).locator('[data-field="text-body"]').first().fill('Um parágrafo.');
    await expect(status(page)).toHaveText('Passo 6 de 7');
    // Salvar fica atrás do fundo do modal: o anel vai no Concluir.
    await expectTarget(page, '[data-dialog-body] .admin-dialog__done');
    await dialog(page).getByRole('button', { name: 'Concluir' }).click();
    await expectTarget(page, '[data-action="save"]');

    await saveBtn(page).click();
    await expect(status(page)).toHaveText('Passo 7 de 7');
    expect(saved.catalogs).toHaveLength(1);
    await expect(card(page).getByRole('button', { name: 'Pular' })).toHaveCount(0);
  });
});
