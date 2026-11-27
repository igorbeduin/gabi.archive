import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, type Page, test } from '@playwright/test';
import { mockCatalogApi } from './fixtures/catalog-mock';

const SHOWCASE_DIR = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../../../packages/catalog/db/showcase'
);

/** 1×1 PNG para os fundos de hover: a miniatura não depende do que existe no R2 (#646). */
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64'
);

const rows = (page: Page) => page.locator('[data-list] tr[data-item]');
const dialog = (page: Page) => page.locator('[data-project-dialog]');

test.describe('Admin Branding (/admin/branding), tabela + modal (#412)', () => {
  test.beforeEach(async ({ page }) => {
    await mockCatalogApi(page);
    // Os hovers do fixture vêm do próprio teste (#646): um que falha no R2 vira "Falha ao carregar"
    // quando o erro chega, e se chegasse depois de o teste guardar as miniaturas, trocava um nó.
    await page.route(/\/hover\/[^/?#]+\.(avif|webp|jpg|png)(\?.*)?$/, (route) =>
      route.fulfill({ status: 200, contentType: 'image/png', body: TINY_PNG })
    );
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

  test('digitar o título troca só a linha aberta, sem recriar o hover (#593)', async ({ page }) => {
    // Abrir relê o case do R2 e, sem alteração na aba, redesenha a tabela de novo (#464). O case
    // relido ganha uma imagem para o teste saber, pela linha, que esse redesenho já passou (#646).
    const langartCase = JSON.parse(readFileSync(join(SHOWCASE_DIR, 'langart.json'), 'utf8'));
    let reread = false;
    await page.route('**/catalogs/showcase/langart.json*', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(
          reread
            ? { ...langartCase, media: [...langartCase.media, langartCase.media[0]] }
            : langartCase
        ),
      })
    );
    await page.goto('/admin/branding');
    const langart = rows(page).filter({ hasText: 'Langart' });
    await expect(langart).toBeVisible();
    reread = true;
    await langart.locator('[data-action="select"]').click();
    await expect(dialog(page)).toBeVisible();
    // Guarda as miniaturas só depois dos dois redesenhos da abertura (a linha marcada e o case
    // relido) e com todos os hovers carregados.
    await expect(langart).toHaveClass(/is-selected/);
    await expect(langart.locator('td').nth(2)).toHaveText('2 imagens');
    const thumbImages = page.locator('[data-list] .data-table__thumb img');
    await expect(thumbImages).toHaveCount(3);
    await expect
      .poll(() =>
        thumbImages.evaluateAll((imgs) =>
          imgs.every(
            (img) =>
              (img as HTMLImageElement).complete && (img as HTMLImageElement).naturalWidth > 0
          )
        )
      )
      .toBe(true);
    const thumbs = await page.locator('[data-list] .data-table__thumb > *').elementHandles();

    const title = dialog(page).locator('[data-field="title"]');
    await title.press('End');
    await title.pressSequentially(' Studio');
    await dialog(page).locator('[data-field="title-en"]').fill('Langart EN');
    await expect(langart.locator('[data-item-title]')).toHaveText('Langart Studio');
    await expect(langart.locator('td').nth(3)).toHaveText('Feito');
    expect(
      await page
        .locator('[data-list] .data-table__thumb > *')
        .evaluateAll(
          (els, before) => els.length === before.length && els.every((el, i) => el === before[i]),
          thumbs
        )
    ).toBe(true);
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

  test('Próxima relê do R2 o case do projeto, como abrir pela linha (#464)', async ({ page }) => {
    // O case da Leticia no R2; a "outra aba" troca o título em inglês depois de a tabela carregar.
    const leticia = JSON.parse(readFileSync(join(SHOWCASE_DIR, 'leticia-piercer.json'), 'utf8'));
    let served = leticia;
    await page.route('**/catalogs/showcase/leticia-piercer.json*', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(served) })
    );
    await page.goto('/admin/branding');
    await expect(rows(page).nth(1)).toHaveAttribute('data-item', 'leticia-piercer');
    await expect(page.locator('[data-r2-status]')).toHaveText('R2 conectado');
    served = { ...leticia, title: { pt: leticia.title, en: 'Salvo na outra aba' } };

    await rows(page).first().locator('[data-action="select"]').click();
    const next = dialog(page).getByRole('button', { name: 'Próxima' });
    await next.click();
    await expect(dialog(page).locator('[data-dialog-title]')).toHaveText('Leticila Piercer');
    await expect(dialog(page).locator('[data-field="title-en"]')).toHaveValue('Salvo na outra aba');
    // O case relido vira a base: nada a salvar, e o foco continua na Próxima.
    await expect(page.locator('[data-action="save"]')).toHaveText('Salvar');
    await expect(next).toBeFocused();
  });
});
