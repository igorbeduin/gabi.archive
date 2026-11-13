import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, type Page, test } from '@playwright/test';
import { mockCatalogApi } from './fixtures/catalog-mock';

/**
 * #380 — Guias do Acervo: o botão "Guias" no pé do menu abre a lista de tarefas, o cartão ocupa
 * o lugar dos links, o passo atual é marcado pelo estado do quadro e o controle dele ganha o
 * anel rosa. Upload, save e reindex respondem com o mock (sem R2).
 */

const DB_DIR = join(dirname(fileURLToPath(import.meta.url)), '../../../../packages/catalog/db');
const FIXTURE = JSON.parse(readFileSync(join(DB_DIR, 'archive.manifest.json'), 'utf8')) as {
  order: string[];
  items: Record<string, { date: string; title: string | { pt: string; en?: string } }>;
};
const items = FIXTURE.order.map((id) => FIXTURE.items[id]);
const NO_DATE = items.filter((item) => !item?.date.trim()).length;
const NO_EN = items.filter(
  (item) => typeof item?.title === 'string' || !item?.title.en?.trim()
).length;

/** 1×1 PNG. */
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64'
);

const guidesBtn = (page: Page) => page.locator('[data-guide-button]');
const card = (page: Page) => page.locator('[data-guide-card]');
const status = (page: Page) => card(page).locator('[data-guide-status]');
const dialog = (page: Page) => page.locator('[data-piece-dialog]');
const saveBtn = (page: Page) => page.locator('[data-action="save"]');

/** O controle tem o anel rosa do passo atual. */
async function expectTarget(page: Page, selector: string) {
  const target = page.locator(selector);
  await expect(target).toHaveClass(/is-guide-target/);
  await expect(page.locator('.is-guide-target')).toHaveCount(await target.count());
  expect(await target.first().evaluate((el) => getComputedStyle(el).boxShadow)).toContain(
    'rgb(232, 82, 138) 0px 0px 0px 3px'
  );
}

async function openAcervo(page: Page) {
  await mockCatalogApi(page);
  const ok = { status: 200, contentType: 'application/json', body: '{"success":true}' };
  await page.route('**/api/media/upload', (route) => route.fulfill(ok));
  await page.route('**/api/db/reindex', (route) => route.fulfill(ok));
  await page.route(/\/archive\/[^/?#]+\.(avif|webp|jpg|png)(\?.*)?$/, (route) =>
    route.fulfill({ status: 200, contentType: 'image/png', body: TINY_PNG })
  );
  const saved: unknown[] = [];
  await page.route('**/api/catalogs/*', async (route) => {
    if (route.request().method() === 'PUT') {
      saved.push(route.request().postDataJSON());
      await route.fulfill(ok);
      return;
    }
    await route.fallback();
  });
  await page.goto('/admin');
  await expect(page.locator('[data-list] tr[data-item]').first()).toBeVisible();
  return saved;
}

test.describe('Admin Guias do Acervo (#380)', () => {
  test('selo e lista de tarefas: as contagens batem com os filtros, e tudo abre pelo teclado', async ({
    page,
  }) => {
    await openAcervo(page);
    await expect(guidesBtn(page)).toHaveAccessibleName(`Guias ${NO_DATE + NO_EN} pendências`);

    await guidesBtn(page).focus();
    await page.keyboard.press('Enter');
    await expect(guidesBtn(page)).toHaveAttribute('aria-expanded', 'true');
    await expect(card(page)).toBeVisible();
    // O cartão ocupa o lugar dos links do menu.
    await expect(page.locator('[data-admin-nav] .admin-nav__links')).toBeHidden();
    await expect(card(page).getByRole('heading', { name: 'O que você quer fazer?' })).toBeFocused();
    await expect(card(page).locator('[data-guide-action="start"]')).toHaveCount(5);
    await expect(card(page).getByRole('button', { name: /^Pôr a data numa peça/ })).toContainText(
      `${NO_DATE} sem data`
    );
    await expect(
      card(page).getByRole('button', { name: /^Traduzir uma peça para o inglês/ })
    ).toContainText(`${NO_EN} sem inglês`);

    // Esc fecha, o menu volta e o foco volta ao botão.
    await page.keyboard.press('Escape');
    await expect(card(page)).toBeHidden();
    await expect(page.locator('[data-admin-nav] .admin-nav__links')).toBeVisible();
    await expect(guidesBtn(page)).toBeFocused();
    await expect(guidesBtn(page)).toHaveAttribute('aria-expanded', 'false');
  });

  test('Subir uma peça nova: Nova peça → arquivo → título → ano → salvar', async ({ page }) => {
    const saved = await openAcervo(page);
    await guidesBtn(page).click();
    await card(page)
      .getByRole('button', { name: /^Subir uma peça nova/ })
      .click();

    await expect(status(page)).toHaveText('Passo 1 de 5');
    await expectTarget(page, '[data-action="new"]');

    await page.getByRole('button', { name: 'Nova peça' }).click();
    await expect(dialog(page)).toBeVisible();
    await expect(status(page)).toHaveText('Passo 2 de 5');
    await expectTarget(page, '[data-inspector] label:has(> [data-field="file"])');
    // Com o modal aberto, o cartão fica na camada de cima, visível sobre o fundo escurecido.
    expect(await card(page).evaluate((el) => el.matches(':popover-open'))).toBe(true);
    await expect(card(page)).toBeVisible();

    await dialog(page)
      .locator('[data-field="file"]')
      .setInputFiles({ name: 'peca.png', mimeType: 'image/png', buffer: TINY_PNG });
    await expect(status(page)).toHaveText('Passo 3 de 5');
    await expectTarget(page, '[data-inspector] [data-field="title"]');

    // Com foco no campo, o anel do guia não apaga o contorno de foco.
    const title = dialog(page).locator('[data-field="title"]');
    await title.focus();
    await page.keyboard.press('ControlOrMeta+A');
    await page.keyboard.type('Zine do guia');
    expect(await title.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe('solid');

    // A peça nova já vem com o ano de hoje: o passo do ano já conta.
    await expect(status(page)).toHaveText('Passo 5 de 5');
    await expectTarget(page, '[data-inspector] .admin-dialog__done');

    await dialog(page).getByRole('button', { name: 'Concluir' }).click();
    await expect(dialog(page)).toBeHidden();
    expect(await card(page).evaluate((el) => el.matches(':popover-open'))).toBe(false);
    await expectTarget(page, '[data-action="save"]');

    await saveBtn(page).click();
    await expect(status(page)).toHaveText('Pronto.');
    await expect(card(page).locator('.guide__done')).toHaveText(
      'Pronto. A peça nova está salva com arquivo, título e ano.'
    );
    await expect(page.locator('.is-guide-target')).toHaveCount(0);
    expect(saved).toHaveLength(1);

    await card(page).getByRole('button', { name: 'Fechar' }).click();
    await expect(card(page)).toBeHidden();
    await expect(guidesBtn(page)).toBeFocused();
  });

  test('Pôr a data numa peça: liga "Sem data", "Abrir uma", ano, salvar', async ({ page }) => {
    await openAcervo(page);
    await guidesBtn(page).click();
    await card(page)
      .getByRole('button', { name: /^Pôr a data numa peça/ })
      .click();

    await expect(page.getByRole('button', { name: /^Sem data/ })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    await expect(status(page)).toHaveText('Passo 1 de 3');
    await expectTarget(page, '[data-list]');

    await card(page).getByRole('button', { name: 'Abrir uma' }).click();
    await expect(dialog(page)).toBeVisible();
    await expect(dialog(page).locator('[data-field="date"]')).toHaveValue('');
    await expect(status(page)).toHaveText('Passo 2 de 3');
    await expectTarget(page, '[data-inspector] [data-field="date"]');

    // Fechar a janela no meio: o cartão oferece reabrir a mesma peça.
    await page.keyboard.press('Escape');
    await card(page).getByRole('button', { name: 'Abrir a peça de novo' }).click();
    await expect(dialog(page)).toBeVisible();

    await dialog(page).locator('[data-field="date"]').fill('2021');
    await expect(status(page)).toHaveText('Passo 3 de 3');
    await dialog(page).getByRole('button', { name: 'Concluir' }).click();
    await saveBtn(page).click();
    await expect(card(page).locator('.guide__done')).toHaveText(
      'Pronto. A peça está salva com o ano.'
    );
  });

  test('Encerrar no meio de um guia tira o destaque e devolve o foco ao botão', async ({
    page,
  }) => {
    await openAcervo(page);
    await guidesBtn(page).click();
    await card(page)
      .getByRole('button', { name: /^Mudar a ordem no site/ })
      .click();
    await expect(page.locator('.is-guide-target')).toHaveCount(1);
    await card(page).getByRole('button', { name: 'Encerrar' }).click();
    await expect(card(page)).toBeHidden();
    await expect(page.locator('.is-guide-target')).toHaveCount(0);
    await expect(guidesBtn(page)).toBeFocused();
  });
});
