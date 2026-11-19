import { expect, type Page, test } from '@playwright/test';
import { mockCatalogApi } from './fixtures/catalog-mock';

const ok = { status: 200, contentType: 'application/json', body: '{"success":true}' };
const rows = (page: Page) => page.locator('[data-list] tr[data-item]');
const dialog = (page: Page) => page.locator('[data-project-dialog]');

type SavedItem = { type: string; src?: string; text?: unknown };

/** A Leste com 11 itens na página (10 imagens e um texto), o caso do aceite da #412. */
const aLesteEleven = {
  title: 'A Leste',
  slug: 'a-leste',
  category: 'trabalhos',
  videoPreview: 'hover/a-leste.jpg',
  media: [
    ...Array.from({ length: 3 }, (_, i) => ({
      type: 'image',
      src: `showcase/a-leste-${i + 1}.jpg`,
      fullWidth: true,
    })),
    { type: 'text', title: 'FICHA TÉCNICA', text: 'Texto do case.' },
    ...Array.from({ length: 7 }, (_, i) => ({
      type: 'image',
      src: `showcase/a-leste-${i + 4}.jpg`,
      fullWidth: true,
    })),
  ],
};

/** 1×1 PNG para as miniaturas das mídias do case. */
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64'
);

/** Grava os PUTs dos cases e responde aos PUTs do manifesto e ao reindex. */
async function captureCaseSaves(page: Page): Promise<Record<string, { media: SavedItem[] }>> {
  const cases: Record<string, { media: SavedItem[] }> = {};
  await page.route('**/api/db/reindex', (route) => route.fulfill(ok));
  await page.route('**/api/showcase/*', async (route) => {
    if (route.request().method() === 'PUT') {
      const slug = decodeURIComponent(
        new URL(route.request().url()).pathname.split('/').pop() ?? ''
      );
      cases[slug] = route.request().postDataJSON();
    }
    await route.fulfill(ok);
  });
  await page.route('**/api/catalogs/*', async (route) => {
    if (route.request().method() === 'PUT') {
      await route.fulfill(ok);
      return;
    }
    await route.fallback();
  });
  return cases;
}

test.describe('Admin Trabalhos (/admin/trabalhos), tabela + modal (#412)', () => {
  test.beforeEach(async ({ page }) => {
    await mockCatalogApi(page);
  });

  test('tabela, contador e R2', async ({ page }) => {
    await page.goto('/admin/trabalhos');
    await expect(rows(page).first()).toBeVisible();

    await expect(page.locator('[data-admin-nav] [data-nav="trabalhos"]')).toHaveClass(/is-active/);
    await expect(page.locator('h1')).toHaveText('Trabalhos');

    const totalCount = page.locator('[data-total-count]');
    expect(Number.parseInt((await totalCount.textContent()) || '0', 10)).toBeGreaterThan(0);

    await expect(page.locator('[data-r2-status]')).toHaveText('R2 conectado');
    await expect(page.locator('[data-r2-status]')).toHaveClass(/is-connected/);
    await expect(page.locator('[data-catalog-source]')).toHaveCount(0);
    await expect(page.locator('text=Catálogo local')).toHaveCount(0);
    const aLeste = rows(page).filter({ hasText: 'A Leste' });
    await expect(aLeste.locator('td').nth(2)).toHaveText('2 imagens e 2 textos');
    await expect(aLeste.locator('td').nth(3)).toHaveText('Usa o PT');
  });

  test('should redirect /admin/showcase to /admin/trabalhos', async ({ page }) => {
    await page.goto('/admin/showcase');
    await expect(page).toHaveURL(/\/admin\/trabalhos\/?$/);
    await expect(page.locator('h1')).toHaveText('Trabalhos');
  });

  test('a busca filtra e a linha abre o modal com a "Página do projeto"', async ({ page }) => {
    await page.goto('/admin/trabalhos');
    await expect(rows(page).first()).toBeVisible();
    const initialCount = await rows(page).count();
    expect(initialCount).toBeGreaterThanOrEqual(3);

    await page.locator('[data-search-input]').fill('Leste');
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page).first().locator('[data-item-title]')).toHaveText('A Leste');

    await rows(page).first().locator('[data-action="select"]').click();
    await expect(dialog(page)).toHaveAttribute('aria-modal', 'true');
    await expect(dialog(page)).toHaveAccessibleName('A Leste');
    await expect(dialog(page).locator('[data-showcase-extras] h3')).toHaveText(
      'Página do projeto: 2 imagens e 2 textos'
    );
    await expect(dialog(page)).toContainText('o visual que aparece ao passar o mouse na listagem');
    await expect(dialog(page).locator('[data-field="title-en"]')).toHaveAttribute(
      'placeholder',
      'Usa o título PT'
    );

    // Esc fecha e o foco volta para a linha.
    await page.keyboard.press('Escape');
    await expect(dialog(page)).not.toBeVisible();
    await expect(rows(page).first().locator('[data-action="select"]')).toBeFocused();
  });

  test('aceite: 11 itens com miniatura; a 2ª imagem sobe ao topo, um texto entra, Concluir e Salvar', async ({
    page,
  }) => {
    await page.route('**/catalogs/showcase/a-leste.json*', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(aLesteEleven),
      })
    );
    // As miniaturas carregam do próprio teste (#504): `showcase/a-leste-N.jpg` não existe no R2, e
    // conforme o 404 chegasse antes ou depois da conferência, o tamanho medido era o do `<img>` ou o
    // do aviso "Falha ao carregar" (que tem teste próprio, abaixo).
    await page.route(/\/showcase\/a-leste-\d+\.jpg$/, (route) =>
      route.fulfill({ status: 200, contentType: 'image/png', body: TINY_PNG })
    );
    const cases = await captureCaseSaves(page);

    await page.goto('/admin/trabalhos');
    await rows(page).filter({ hasText: 'A Leste' }).locator('[data-action="select"]').click();

    const items = dialog(page).locator('[data-media-list] [data-media-index]');
    await expect(items).toHaveCount(11);
    await expect(dialog(page).locator('.project-page__thumb')).toHaveCount(10);
    const thumb = dialog(page).locator('.project-page__thumb > img').first();
    await expect(thumb).toHaveJSProperty('naturalWidth', 1);
    await expect(thumb).toHaveCSS('width', '120px');
    await expect(thumb).toHaveCSS('height', '80px');
    await expect(items.first().locator('.project-page__num')).toHaveText('1');

    // A segunda imagem sobe para o topo sem sair do modal; o foco acompanha o botão.
    await dialog(page).locator('[data-action="move-media-up"][data-index="1"]').click();
    await expect(items.first()).toContainText('a-leste-2.jpg');
    await expect(items.nth(1)).toContainText('a-leste-1.jpg');
    await expect(dialog(page)).toBeVisible();

    await dialog(page).getByRole('button', { name: 'Adicionar texto' }).click();
    await expect(items).toHaveCount(12);
    const body = dialog(page).locator('[data-field="text-body"][data-index="11"]');
    await expect(body).toBeFocused();
    await body.fill('Novo bloco');

    await dialog(page).getByRole('button', { name: 'Concluir' }).click();
    await expect(dialog(page)).not.toBeVisible();
    await expect(rows(page).filter({ hasText: 'A Leste' }).locator('td').nth(2)).toHaveText(
      '10 imagens e 2 textos'
    );
    await expect(page.locator('[data-action="save"]')).toHaveText('Salvar 1 alteração');
    await page.locator('[data-action="save"]').click();
    await expect(page.locator('[data-toast]')).toContainText('Salvo no R2');
    await expect(page.locator('[data-save-status]')).toHaveText('Alterações salvas.');

    const media = cases['a-leste'].media;
    expect(media).toHaveLength(12);
    expect(media[0].src).toBe('showcase/a-leste-2.jpg');
    expect(media[1].src).toBe('showcase/a-leste-1.jpg');
    expect(media[11]).toEqual({ type: 'text', text: 'Novo bloco' });
  });

  // #504: a miniatura que não carrega vira o aviso "Falha ao carregar" no mesmo 120×80 da imagem.
  // O `min-height` de `.board__media-empty` esticava o aviso para 128 px de altura, e o aceite acima
  // falhava com a máquina carregada: as imagens do fixture não existem no R2, e o 404 chegava antes
  // da conferência do tamanho. Aqui o 404 é do próprio teste, então chega sempre.
  test('a miniatura que não carrega fica no mesmo 120×80', async ({ page }) => {
    await page.route('**/catalogs/showcase/a-leste.json*', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(aLesteEleven),
      })
    );
    await page.route(/\/showcase\/a-leste-\d+\.jpg$/, (route) =>
      route.fulfill({ status: 404, contentType: 'text/plain', body: 'fora do R2' })
    );

    await page.goto('/admin/trabalhos');
    await rows(page).filter({ hasText: 'A Leste' }).locator('[data-action="select"]').click();

    const broken = dialog(page).locator('.project-page__thumb > .board__media-empty').first();
    await expect(broken).toHaveText('Falha ao carregar');
    await expect(broken).toHaveCSS('width', '120px');
    await expect(broken).toHaveCSS('height', '80px');
  });
});
