import { expect, type Page, test } from '@playwright/test';
import { mockCatalogApi } from './fixtures/catalog-mock';

const colagensFixture = {
  version: 1,
  catalog: 'colagens',
  order: ['flor', 'ceu'],
  items: {
    flor: {
      id: 'flor',
      key: 'colagens/flor',
      alt: 'Flor suave',
      width: 1208,
      height: 1400,
      ext: 'jpg',
      // Campos antigos (#305): o manifesto do R2 ainda os tem, e o admin não os mostra nem grava.
      z: 1,
      rotation: -12,
      scale: 1.25,
    },
    ceu: { id: 'ceu', key: 'colagens/ceu', title: 'Céu', width: 800, height: 600, ext: 'jpg' },
  },
};

/** 1×1 PNG para as miniaturas: as peças do fixture não existem no R2. */
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64'
);

const ok = { status: 200, contentType: 'application/json', body: '{"success":true}' };
const rows = (page: Page) => page.locator('[data-list] tr[data-item]');
const dialog = (page: Page) => page.locator('[data-piece-dialog]');
const saveBtn = (page: Page) => page.locator('[data-action="save"]');

/** Grava os PUTs do manifesto das Colagens e responde ao reindex. */
async function captureSaves(page: Page): Promise<Record<string, unknown>[]> {
  const puts: Record<string, unknown>[] = [];
  await page.route('**/api/db/reindex', (route) => route.fulfill(ok));
  await page.route('**/api/catalogs/colagens', async (route) => {
    if (route.request().method() !== 'PUT') {
      await route.fallback();
      return;
    }
    puts.push(route.request().postDataJSON());
    await route.fulfill(ok);
  });
  return puts;
}

async function openColagens(page: Page) {
  await page.goto('/admin/colagens');
  await expect(rows(page).first()).toBeVisible();
}

test.describe('Admin Colagens (/admin/colagens), tabela + modal (#411)', () => {
  test.beforeEach(async ({ page }) => {
    await mockCatalogApi(page, { colagens: colagensFixture });
    // Com o "Falha ao carregar" (#464), uma miniatura que dá 404 deixa de ser `<img>`.
    await page.route(/\/colagens\/[^/?#]+\.(avif|webp|jpg|png)(\?.*)?$/, (route) =>
      route.fulfill({ status: 200, contentType: 'image/png', body: TINY_PNG })
    );
  });

  test('tabela com Nº e Peça, barra do pé com R2 e Salvar sem alterações', async ({ page }) => {
    await openColagens(page);

    const nav = page.locator('[data-admin-nav]');
    await expect(nav.locator('[data-nav="colagens"]')).toHaveClass(/is-active/);
    await expect(page.locator('h1')).toHaveText('Colagens');
    await expect(page.locator('[data-total-count]')).toHaveText('2');

    await expect(page.locator('[data-list] th[scope="col"]')).toHaveText(['Nº', 'Peça']);
    await expect(rows(page)).toHaveCount(2);
    await expect(rows(page).first().locator('.data-table__num')).toHaveText('1');
    await expect(rows(page).first().locator('.data-table__num')).toHaveCSS('text-align', 'right');
    await expect(rows(page).first().locator('[data-item-title]')).toHaveText('Flor suave');
    await expect(rows(page).first().locator('.data-table__id')).toHaveText('flor');
    await expect(rows(page).first().locator('.data-table__thumb img')).toHaveCSS(
      'object-fit',
      'contain'
    );
    // Sem a grade de cartões nem a ficha na coluna da direita.
    await expect(page.locator('.board__card')).toHaveCount(0);
    await expect(page.locator('.board__inspector')).toHaveCount(0);

    await expect(page.locator('[data-r2-status]')).toHaveText('R2 conectado');
    await expect(page.locator('[data-save-status]')).toHaveAttribute('role', 'status');
    await expect(page.locator('[data-save-status]')).toHaveText('Sem alterações.');
    await expect(saveBtn(page)).toHaveText('Salvar');
    await expect(saveBtn(page)).toBeDisabled();
  });

  test('abrir uma peça, mudar o título, Concluir e Salvar', async ({ page }) => {
    const puts = await captureSaves(page);
    await openColagens(page);

    await rows(page)
      .first()
      .getByRole('button', { name: /Flor suave/ })
      .click();
    await expect(dialog(page)).toBeVisible();
    await expect(dialog(page)).toHaveAttribute('aria-modal', 'true');
    await expect(dialog(page).getByRole('heading')).toHaveText('Flor suave');
    await expect(dialog(page).locator('[data-position]')).toHaveText('Posição 1 de 2');
    await expect(dialog(page).getByLabel('Trocar arquivo')).toBeAttached();
    await expect(dialog(page)).toContainText(
      'A posição no palco se ajusta arrastando na página /colagens.'
    );

    await dialog(page).getByLabel('Título').fill('Flor nova');
    await expect(rows(page).first().locator('[data-item-title]')).toHaveText('Flor nova');
    await expect(dialog(page).getByRole('heading')).toHaveText('Flor nova');
    await expect(saveBtn(page)).toHaveText('Salvar 1 alteração');
    await expect(page.locator('[data-save-status]')).toHaveText('1 alteração não salva');

    await dialog(page).getByRole('button', { name: 'Concluir' }).click();
    await expect(dialog(page)).toBeHidden();
    await expect(page.locator('[data-item="flor"] [data-action="select"]')).toBeFocused();

    await saveBtn(page).click();
    await expect(page.locator('[data-toast]')).toContainText('Salvo no R2');
    expect(puts).toHaveLength(1);
    const saved = puts[0] as { order: string[]; items: Record<string, Record<string, unknown>> };
    expect(saved.order).toEqual(['flor', 'ceu']);
    expect(saved.items.flor).toMatchObject({
      id: 'flor',
      key: 'colagens/flor',
      title: 'Flor nova',
    });
    await expect(page.locator('[data-save-status]')).toHaveText('Alterações salvas.');
    await expect(saveBtn(page)).toBeDisabled();
  });

  test('digitar o título troca só a linha aberta, sem recriar as miniaturas (#593)', async ({
    page,
  }) => {
    await openColagens(page);
    const open = rows(page).first();
    await open.getByRole('button', { name: /Flor suave/ }).click();
    await expect(dialog(page)).toBeVisible();
    // Depois de abrir: abrir redesenha a tabela para marcar a linha.
    const thumbs = await page.locator('[data-list] img').elementHandles();
    expect(thumbs).toHaveLength(2);

    const title = dialog(page).getByLabel('Título');
    await title.press('End');
    await title.pressSequentially(' nova');
    await expect(open.locator('[data-item-title]')).toHaveText('Flor suave nova');
    expect(
      await page
        .locator('[data-list] img')
        .evaluateAll(
          (els, before) => els.length === before.length && els.every((el, i) => el === before[i]),
          thumbs
        )
    ).toBe(true);
  });

  test('↑ ↓ reordenam, Anterior e Próxima andam, Esc fecha e o foco volta', async ({ page }) => {
    const puts = await captureSaves(page);
    await openColagens(page);

    // Clique fora do botão da peça: a linha inteira abre o modal.
    await rows(page).nth(1).locator('td').first().click();
    await expect(dialog(page).locator('[data-position]')).toHaveText('Posição 2 de 2');
    await expect(rows(page).nth(1)).toHaveClass(/is-selected/);

    await dialog(page).getByRole('button', { name: 'Mover para cima' }).click();
    await expect(dialog(page).locator('[data-position]')).toHaveText('Posição 1 de 2');
    await expect(rows(page).first()).toHaveAttribute('data-item', 'ceu');

    await dialog(page).getByRole('button', { name: 'Próxima' }).click();
    await expect(dialog(page).getByRole('heading')).toHaveText('Flor suave');
    await dialog(page).getByRole('button', { name: 'Anterior' }).click();
    await expect(dialog(page).getByRole('heading')).toHaveText('Céu');

    await page.keyboard.press('Escape');
    await expect(dialog(page)).toBeHidden();
    await expect(page.locator('[data-item="ceu"] [data-action="select"]')).toBeFocused();

    await saveBtn(page).click();
    await expect(page.locator('[data-toast]')).toContainText('Salvo no R2');
    expect((puts[0] as { order: string[] }).order).toEqual(['ceu', 'flor']);
  });

  test('Nova peça abre o modal com "Enviar arquivo"; o save espera o arquivo', async ({ page }) => {
    const puts = await captureSaves(page);
    await openColagens(page);

    await page.getByRole('button', { name: 'Nova peça' }).click();
    await expect(dialog(page)).toBeVisible();
    await expect(dialog(page).getByLabel('Enviar arquivo')).toBeAttached();
    await expect(dialog(page).getByLabel('Título')).toHaveValue('Nova peça');
    await expect(dialog(page).locator('[data-position]')).toHaveText('Posição 1 de 3');
    await expect(rows(page)).toHaveCount(3);
    await expect(rows(page).first().locator('.board__media-empty')).toHaveText('Sem arquivo');
    await expect(page.locator('[data-total-count]')).toHaveText('3');

    await dialog(page).getByRole('button', { name: 'Fechar' }).click();
    await saveBtn(page).click();
    await expect(page.locator('[data-toast]')).toContainText(
      'Envie o arquivo de cada peça nova antes de salvar.'
    );
    expect(puts).toHaveLength(0);
  });

  test('Apagar tira a peça da lista e o Salvar grava sem ela', async ({ page }) => {
    const puts = await captureSaves(page);
    await openColagens(page);

    await rows(page).first().locator('[data-action="select"]').click();
    page.once('dialog', (confirm) => void confirm.accept());
    await dialog(page).getByRole('button', { name: 'Apagar peça' }).click();
    await expect(dialog(page)).toBeHidden();
    await expect(rows(page)).toHaveCount(1);
    await expect(page.locator('[data-item="ceu"] [data-action="select"]')).toBeFocused();

    await saveBtn(page).click();
    await expect(page.locator('[data-toast]')).toContainText('Salvo no R2');
    const saved = puts[0] as { order: string[]; items: Record<string, unknown> };
    expect(saved.order).toEqual(['ceu']);
    expect(saved.items).not.toHaveProperty('flor');
  });

  test('should not show z, rotation or scale and drop them on save (#305)', async ({ page }) => {
    const puts = await captureSaves(page);
    await openColagens(page);
    await page.locator('[data-action="select"][data-id="flor"]').click();

    const form = page.locator('[data-dialog-form]');
    await expect(form.locator('[data-field="title"]')).toHaveValue('Flor suave');
    await expect(form.locator('[data-field="z"]')).toHaveCount(0);
    await expect(form.locator('[data-field="rotation"]')).toHaveCount(0);
    await expect(form.locator('[data-field="scale"]')).toHaveCount(0);
    await expect(form).not.toContainText('Rotação');
    await expect(form).not.toContainText('Escala');

    await form.locator('[data-field="title"]').fill('Flor nova');
    await dialog(page).getByRole('button', { name: 'Concluir' }).click();
    await saveBtn(page).click();
    await expect.poll(() => puts.length).toBe(1);

    const saved = puts[0] as { items: Record<string, Record<string, unknown>> };
    expect(saved.items.flor).toMatchObject({ id: 'flor', title: 'Flor nova' });
    expect(saved.items.flor).not.toHaveProperty('z');
    expect(saved.items.flor).not.toHaveProperty('rotation');
    expect(saved.items.flor).not.toHaveProperty('scale');
  });

  test('miniatura e prévia quebradas mostram "Falha ao carregar" (#464)', async ({ page }) => {
    await page.route(/\/colagens\/flor\.(avif|webp|jpg)(\?.*)?$/, (route) =>
      route.fulfill({ status: 404, contentType: 'text/plain', body: 'fora do R2' })
    );
    await openColagens(page);
    await expect(rows(page).first().locator('.board__media-empty')).toHaveText('Falha ao carregar');

    await rows(page).first().locator('[data-action="select"]').click();
    await expect(dialog(page).locator('[data-preview] .board__media-empty')).toHaveText(
      'Falha ao carregar'
    );
  });
});
