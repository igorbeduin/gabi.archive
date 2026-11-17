import { expect, type Page, test } from '@playwright/test';
import { mockCatalogApi } from './fixtures/catalog-mock';

const rows = (page: Page) => page.locator('[data-list] tr[data-item]');
const dialog = (page: Page) => page.locator('[data-project-dialog]');

test.describe('Admin Branding (/admin/branding), tabela + modal (#412)', () => {
  test.beforeEach(async ({ page }) => {
    await mockCatalogApi(page);
  });

  test('tabela com as quatro colunas, contador, R2 e Salvar', async ({ page }) => {
    await page.goto('/admin/branding');
    await expect(rows(page).first()).toBeVisible();

    const nav = page.locator('[data-admin-nav]');
    await expect(nav.locator('[data-nav="branding"]')).toHaveClass(/is-active/);
    await expect(page.locator('h1')).toHaveText('Branding');

    const totalCount = page.locator('[data-total-count]');
    await expect(totalCount).toBeVisible();
    expect(Number.parseInt((await totalCount.textContent()) || '0', 10)).toBeGreaterThan(0);

    await expect(page.locator('[data-list] th[scope="col"]')).toHaveText([
      'Nº',
      'Projeto',
      'Página do projeto',
      'Título em inglês',
    ]);
    const langart = rows(page).filter({ hasText: 'Langart' });
    await expect(langart.locator('.data-table__id')).toHaveText('/showcase/langart');
    await expect(langart.locator('td').nth(2)).toHaveText('1 imagem');
    await expect(langart.locator('.data-table__thumb img')).toHaveCSS('width', '80px');
    await expect(langart.locator('.data-table__thumb img')).toHaveCSS('height', '50px');
    // Sem a grade de cartões nem a ficha na coluna da direita.
    await expect(page.locator('.board__card')).toHaveCount(0);
    await expect(page.locator('.board__inspector')).toHaveCount(0);

    const r2Badge = page.locator('[data-r2-status]');
    await expect(r2Badge).toHaveText('R2 conectado');
    await expect(r2Badge).toHaveClass(/is-connected/);
    await expect(page.locator('[data-save-status]')).toHaveText('Sem alterações.');
    await expect(page.locator('[data-catalog-source]')).toHaveCount(0);
    await expect(page.locator('text=Catálogo local')).toHaveCount(0);

    await expect(page.locator('[data-action="new"]')).toHaveText('Novo projeto');
    await expect(page.locator('[data-action="save"]')).toBeDisabled();
  });

  test('a busca filtra as linhas em tempo real', async ({ page }) => {
    await page.goto('/admin/branding');
    await expect(rows(page).first()).toBeVisible();

    const searchInput = page.locator('[data-search-input]');
    const initialCount = await rows(page).count();
    expect(initialCount).toBeGreaterThanOrEqual(3);

    await searchInput.fill('Langart');
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page).first().locator('[data-item-title]')).toHaveText('Langart');

    await searchInput.fill('');
    await expect(rows(page)).toHaveCount(initialCount);
  });

  test('"Novo projeto" cria o projeto e já abre o modal; o título gera o slug', async ({
    page,
  }) => {
    await page.goto('/admin/branding');
    await expect(rows(page).first()).toBeVisible();

    await page.locator('[data-action="new"]').click();
    await expect(dialog(page)).toBeVisible();
    await expect(dialog(page).locator('[data-showcase-extras]')).toBeVisible();
    await expect(dialog(page)).toContainText('Enviar fundo de hover');
    await expect(rows(page).first().locator('.board__media-empty')).toHaveText('Sem hover');

    await dialog(page).locator('[data-field="title"]').fill('Estúdio Aurora');
    await expect(dialog(page).locator('[data-field="slug"]')).toHaveValue('estudio-aurora');
    await expect(dialog(page).locator('[data-dialog-title]')).toHaveText('Estúdio Aurora');
  });

  test('↑ no modal sobe o projeto na lista e o Salvar conta a alteração', async ({ page }) => {
    await page.goto('/admin/branding');
    await expect(rows(page).nth(1)).toBeVisible();
    const secondTitle = await rows(page).nth(1).locator('[data-item-title]').textContent();

    await rows(page).nth(1).locator('[data-action="select"]').click();
    await expect(dialog(page).locator('[data-position]')).toHaveText(/^Posição 2 de /);
    await dialog(page).locator('[data-action="move-up"]').click();
    await expect(dialog(page).locator('[data-position]')).toHaveText(/^Posição 1 de /);
    await expect(page.locator('[data-toast]')).toHaveClass(/is-visible/);

    await dialog(page).getByRole('button', { name: 'Concluir' }).click();
    await expect(rows(page).first().locator('[data-item-title]')).toHaveText(secondTitle ?? '');
    await expect(page.locator('[data-action="save"]')).toHaveText('Salvar 1 alteração');
    await expect(page.locator('[data-save-status]')).toHaveText('1 alteração não salva');
  });
});
