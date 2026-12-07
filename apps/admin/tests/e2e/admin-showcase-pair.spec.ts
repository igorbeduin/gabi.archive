import { expect, type Page, test } from '@playwright/test';
import { mockCatalogApi } from './fixtures/catalog-mock';
import { fulfillTinyImage, getOnly } from './fixtures/read-route';

/**
 * #725 — "Lado a lado" na "Página do projeto": duas mídias numa linha do case. O fixture de
 * Catarine Camargo tem a imagem do hover e depois um par (a 2ª com `pairWithNext`, ao lado da 3ª).
 * O teste desfaz esse par, junta a 1ª com a 2ª, salva, e depois desfaz e salva de novo.
 */
const ok = { status: 200, contentType: 'application/json', body: '{"success":true}' };

type SavedItem = { type: string; src?: string; pairWithNext?: boolean };
type SavedCase = { media: SavedItem[] };

const pairButton = (page: Page, index: number) =>
  page.locator(`[data-action="pair-media"][data-index="${index}"]`);
const row = (page: Page, index: number) => page.locator(`[data-media-index="${index}"]`);

test('Branding: junta duas mídias lado a lado, salva e desfaz', async ({ page }) => {
  await mockCatalogApi(page);
  await page.route(/\.(avif|webp|jpg|png)(\?.*)?$/, fulfillTinyImage);
  const docs: SavedCase[] = [];
  const saves: SavedItem[][] = [];
  await page.route('**/api/db/reindex', (route) => route.fulfill(ok));
  await page.route('**/api/showcase/*', async (route) => {
    // O Salvar grava todos os cases da lista; só o de Catarine Camargo interessa.
    if (route.request().method() === 'PUT' && route.request().url().endsWith('/catarine-camargo')) {
      docs.push(route.request().postDataJSON());
      saves.push(docs[docs.length - 1].media);
    }
    await route.fulfill(ok);
  });
  // Reaberto depois de salvar, o case é relido do R2 (#464): devolve o último documento gravado.
  // Registrada depois do mock: o Playwright tenta primeiro a rota mais recente.
  await page.route(
    '**/catalogs/showcase/catarine-camargo.json*',
    getOnly(async (route) => {
      const saved = docs.at(-1);
      if (!saved) {
        await route.fallback();
        return;
      }
      await route.fulfill({ ...ok, body: JSON.stringify(saved) });
    })
  );
  await page.route('**/api/catalogs/*', async (route) => {
    if (route.request().method() === 'PUT') {
      await route.fulfill(ok);
      return;
    }
    await route.fallback();
  });

  await page.goto('/admin/branding');
  await page
    .locator('[data-list] tr[data-item]', { hasText: 'Catarine Camargo' })
    .locator('[data-action="select"]')
    .click();
  await expect(page.locator('[data-media-list] [data-media-index]')).toHaveCount(3);

  // O par do fixture: a 2ª ligada com a 3ª; a 1ª não pode entrar (seriam três na linha).
  const second = pairButton(page, 1);
  await expect(second).toHaveAttribute('aria-pressed', 'true');
  await expect(second).toHaveAccessibleName('Item 2 lado a lado com o item 3');
  await expect(pairButton(page, 0)).toHaveCount(0);
  await expect(pairButton(page, 2)).toHaveCount(0);
  await expect(row(page, 1)).toHaveAttribute('data-pair', 'first');
  await expect(row(page, 2)).toHaveAttribute('data-pair', 'second');
  // Alvo de toque de 44 px.
  const box = await second.boundingBox();
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);

  // Desfaz: o foco fica no botão, que continua lá, desligado; a 1ª passa a poder juntar.
  await second.click();
  await expect(pairButton(page, 1)).toHaveAttribute('aria-pressed', 'false');
  await expect(pairButton(page, 1)).toBeFocused();
  await expect(row(page, 1)).not.toHaveAttribute('data-pair');

  // Junta a 1ª com a 2ª, pelo teclado.
  await pairButton(page, 0).focus();
  await page.keyboard.press('Enter');
  await expect(pairButton(page, 0)).toHaveAttribute('aria-pressed', 'true');
  await expect(pairButton(page, 0)).toBeFocused();
  await expect(pairButton(page, 1)).toHaveCount(0);
  await expect(row(page, 0)).toHaveAttribute('data-pair', 'first');
  await expect(row(page, 1)).toHaveAttribute('data-pair', 'second');

  await page.getByRole('button', { name: 'Concluir' }).click();
  await page.locator('[data-action="save"]').click();
  await expect(page.locator('[data-toast]')).toContainText('Salvo no R2');
  expect(saves.at(-1)?.map((item) => item.pairWithNext ?? false)).toEqual([true, false, false]);

  // Desfaz e salva de novo: nenhum par no documento.
  await page
    .locator('[data-list] tr[data-item]', { hasText: 'Catarine Camargo' })
    .locator('[data-action="select"]')
    .click();
  await pairButton(page, 0).click();
  await expect(pairButton(page, 0)).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('[data-media-list] [data-pair]')).toHaveCount(0);
  await page.getByRole('button', { name: 'Concluir' }).click();
  await page.locator('[data-action="save"]').click();
  await expect.poll(() => saves.length).toBe(2);
  expect(saves[1].some((item) => 'pairWithNext' in item)).toBe(false);
});
