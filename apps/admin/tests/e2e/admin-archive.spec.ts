import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, type Page, test } from '@playwright/test';
import { mockCatalogApi } from './fixtures/catalog-mock';
import { getOnly } from './fixtures/read-route';

/** 8×8 JPEG generated locally so thumbnail decode does not depend on the CDN. */
const ARCHIVE_JPG_FIXTURE = Buffer.from(
  '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAUDBAQEAwUEBAQFBQUGBwwIBwcHBw8LCwkMEQ8SEhEPERETFhwXExQaFRERGCEYGh0dHx8fExciJCIeJBweHx7/2wBDAQUFBQcGBw4ICA4eFBEUHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh7/wAARCAAIAAgDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDzWiiivmT9wP/Z',
  'base64'
);

async function mockArchiveImages(page: Page) {
  // Serve the JPEG fixture for every format the card may ask for. A <source>
  // that 404s does not fall back to the <img> — it breaks the image — and the
  // real catalog items are extension-less keys rendered through <picture>.
  // Chromium sniffs the bytes, so JPEG bytes decode under any extension.
  await page.route(
    /\/archive\/[^/?#]+\.(avif|webp|jpg|png)(\?.*)?$/,
    getOnly(async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'image/jpeg',
        body: ARCHIVE_JPG_FIXTURE,
      });
    })
  );
}

const DB_DIR = join(dirname(fileURLToPath(import.meta.url)), '../../../../packages/catalog/db');
const FIXTURE = JSON.parse(readFileSync(join(DB_DIR, 'archive.manifest.json'), 'utf8')) as {
  order: string[];
  items: Record<string, { date: string }>;
};
const NO_DATE = FIXTURE.order.filter((id) => !FIXTURE.items[id]?.date.trim());

const rows = (page: Page) => page.locator('[data-list] tr[data-item]');
const dialog = (page: Page) => page.locator('[data-piece-dialog]');
const saveBtn = (page: Page) => page.locator('[data-action="save"]');

async function openAcervo(page: Page) {
  await page.goto('/admin');
  await expect(rows(page).first()).toBeVisible();
}

test.describe('Admin Acervo (/admin)', () => {
  test.beforeEach(async ({ page }) => {
    await mockCatalogApi(page);
    await mockArchiveImages(page);
  });

  test('mostra menu, título, contagem, R2 e o Salvar sem alterações', async ({ page }) => {
    await openAcervo(page);

    const nav = page.locator('[data-admin-nav]');
    await expect(nav.locator('[data-nav="archive"]')).toHaveClass(/is-active/);
    await expect(page.locator('h1')).toHaveText('Acervo');
    await expect(page.locator('[data-total-count]')).toHaveText(String(FIXTURE.order.length));

    const r2Badge = page.locator('[data-r2-status]');
    await expect(r2Badge).toHaveText('R2 conectado');
    await expect(r2Badge).toHaveClass(/is-connected/);
    await expect(page.locator('[data-save-status]')).toHaveText('Sem alterações.');
    await expect(page.locator('[data-save-status]')).toHaveAttribute('role', 'status');

    await expect(page.getByRole('button', { name: 'Nova peça' })).toBeVisible();
    await expect(saveBtn(page)).toHaveText('Salvar');
    await expect(saveBtn(page)).toBeDisabled();
    // Só a Tabela: sem Grade e sem seletor de vista.
    await expect(page.getByRole('button', { name: /^Grade/ })).toHaveCount(0);
    await expect(page.locator('[data-list] table caption')).toHaveCount(1);
    await expect(page.locator('[data-list] th[scope="col"]')).toHaveCount(5);
  });

  test('erro do R2: aviso com "Tentar de novo" e nenhuma linha', async ({ page }) => {
    await page.unroute('**/api/catalogs/*');
    await page.route('**/api/catalogs/*', async (route) => {
      if (route.request().method() !== 'GET') {
        await route.continue();
        return;
      }
      await route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'Binding R2 ausente neste ambiente.' }),
      });
    });

    await page.goto('/admin');

    await expect(page.locator('.board__error')).toContainText(
      'Não foi possível carregar o catálogo do R2'
    );
    await expect(page.locator('[data-action="retry"]')).toBeVisible();
    await expect(rows(page)).toHaveCount(0);
    await expect(page.locator('[data-r2-status]')).toHaveText('R2 off');
    await expect(page.locator('[data-r2-status]')).not.toHaveClass(/is-connected/);
  });

  test('a busca filtra as linhas em tempo real', async ({ page }) => {
    await openAcervo(page);
    const search = page.locator('[data-search-input]');
    await search.fill('Cavalo');
    const filtered = await rows(page).count();
    expect(filtered).toBeGreaterThan(0);
    expect(filtered).toBeLessThan(FIXTURE.order.length);
    await search.fill('');
    await expect(rows(page)).toHaveCount(FIXTURE.order.length);
  });

  test('filtros do que falta: contagens do catálogo e "Sem data"', async ({ page }) => {
    await openAcervo(page);
    const filters = page.getByRole('group', { name: 'Filtrar peças' });
    const n = FIXTURE.order.length;
    await expect(filters.getByRole('button')).toHaveText([
      `Todas ${n}`,
      `Sem data ${NO_DATE.length}`,
      `Sem cliente ${n}`,
      `Sem inglês ${n}`,
    ]);

    const noDate = filters.getByRole('button', { name: /^Sem data/ });
    await noDate.click();
    await expect(noDate).toHaveAttribute('aria-pressed', 'true');
    await expect(rows(page)).toHaveCount(NO_DATE.length);
    await expect(rows(page).locator('.data-table__missing')).toHaveText(
      NO_DATE.map(() => 'sem data')
    );
    expect(await rows(page).evaluateAll((els) => els.map((el) => el.dataset.item))).toEqual(
      NO_DATE
    );

    await filters.getByRole('button', { name: /^Todas/ }).click();
    await expect(rows(page)).toHaveCount(n);
  });

  test('Nova peça abre o modal e o título vai para a linha', async ({ page }) => {
    await openAcervo(page);
    await page.getByRole('button', { name: 'Nova peça' }).click();
    await expect(dialog(page)).toBeVisible();
    await expect(dialog(page)).toHaveAttribute('aria-modal', 'true');
    // Peça sem arquivo: o campo é "Enviar arquivo" (com arquivo, "Trocar arquivo").
    await expect(dialog(page).getByLabel('Enviar arquivo')).toBeAttached();
    await expect(page.locator('[data-field="title"]')).toHaveValue('Nova peça');
    await expect(rows(page).first().locator('.board__media-empty')).toHaveText('Sem arquivo');
    await expect(page.locator('.dialog-form__preview .board__media-empty')).toHaveText(
      'Envie o arquivo'
    );

    await page.locator('[data-field="title"]').fill('Zine E2E Special Test');
    await expect(rows(page).first().locator('[data-item-title]')).toHaveText(
      'Zine E2E Special Test'
    );
    await expect(dialog(page).getByRole('heading')).toHaveText('Zine E2E Special Test');
  });

  test('clicar na linha abre o modal; ↑ move, Esc fecha, o foco volta e o Salvar grava', async ({
    page,
  }) => {
    const ok = { status: 200, contentType: 'application/json', body: '{"success":true}' };
    let saved: { order?: string[] } = {};
    await page.route('**/api/db/reindex', (route) => route.fulfill(ok));
    await page.route('**/api/catalogs/*', async (route) => {
      if (route.request().method() === 'PUT') {
        saved = route.request().postDataJSON();
        await route.fulfill(ok);
        return;
      }
      await route.fallback();
    });
    await openAcervo(page);
    const second = FIXTURE.order[1] as string;

    // Clique na célula de data, fora do botão: a linha inteira abre a peça.
    await rows(page).nth(1).locator('td').nth(3).click();
    await expect(dialog(page)).toBeVisible();
    await expect(rows(page).nth(1)).toHaveClass(/is-selected/);
    await expect(dialog(page).locator('[data-position]')).toHaveText(
      `Posição 2 de ${FIXTURE.order.length}`
    );
    await expect(dialog(page).getByLabel('Trocar arquivo')).toBeAttached();

    await dialog(page).getByRole('button', { name: 'Mover para cima' }).click();
    await expect(dialog(page).locator('[data-position]')).toHaveText(
      `Posição 1 de ${FIXTURE.order.length}`
    );
    await expect(page.locator('[data-toast]')).toHaveClass(/is-visible/);
    await expect(rows(page).first()).toHaveAttribute('data-item', second);
    await expect(saveBtn(page)).toHaveText('Salvar 1 alteração');
    await expect(page.locator('[data-save-status]')).toHaveText('1 alteração não salva');

    await page.keyboard.press('Escape');
    await expect(dialog(page)).toBeHidden();
    await expect(page.locator(`[data-item="${second}"] [data-action="select"]`)).toBeFocused();

    await saveBtn(page).click();
    await expect(page.locator('[data-toast]')).toContainText('Salvo no R2');
    expect(saved.order?.slice(0, 2)).toEqual([second, FIXTURE.order[0]]);
    await expect(page.locator('[data-save-status]')).toHaveText('Alterações salvas.');
    await expect(saveBtn(page)).toBeDisabled();
  });

  test('Anterior e Próxima andam entre as peças do filtro; X, Concluir e clique fora fecham', async ({
    page,
  }) => {
    await openAcervo(page);
    await page.getByRole('button', { name: /^Sem data/ }).click();
    await rows(page).first().click();
    const id = dialog(page).locator('.edit-form__hint code').last();
    await expect(id).toHaveText(NO_DATE[0] as string);

    await dialog(page).getByRole('button', { name: 'Próxima' }).click();
    await expect(id).toHaveText(NO_DATE[1] as string);
    await expect(dialog(page).getByRole('button', { name: 'Próxima' })).toBeFocused();
    await dialog(page).getByRole('button', { name: 'Anterior' }).click();
    await expect(id).toHaveText(NO_DATE[0] as string);

    await dialog(page).getByRole('button', { name: 'Fechar' }).click();
    await expect(dialog(page)).toBeHidden();

    await rows(page).first().click();
    await dialog(page).getByRole('button', { name: 'Concluir' }).click();
    await expect(dialog(page)).toBeHidden();
    await expect(page.locator(`[data-item="${NO_DATE[0]}"] [data-action="select"]`)).toBeFocused();

    await rows(page).first().click();
    await expect(dialog(page)).toBeVisible();
    // Canto de cima da tela: fora do modal, no fundo escuro.
    await page.mouse.click(5, 5);
    await expect(dialog(page)).toBeHidden();
  });

  test('digitar no modal troca só a linha aberta: as miniaturas continuam os mesmos nós (#593)', async ({
    page,
  }) => {
    await openAcervo(page);
    const open = rows(page).nth(1);
    await open.locator('[data-action="select"]').click();
    await expect(dialog(page)).toBeVisible();
    // Depois de abrir: abrir redesenha a tabela para marcar a linha.
    const openThumb = await open.locator('img').elementHandle();
    const otherThumb = await rows(page).first().locator('img').elementHandle();

    const title = dialog(page).locator('[data-field="title"]');
    await title.fill('');
    await title.pressSequentially('Cartaz novo');
    await dialog(page).locator('[data-field="client"]').fill('Aleste');
    await expect(open.locator('[data-item-title]')).toHaveText('Cartaz novo');
    await expect(open.locator('td').nth(4)).toHaveText('Aleste');
    await expect(saveBtn(page)).toHaveText('Salvar 1 alteração');
    // O mesmo `<img>` de antes de digitar, na linha aberta e na vizinha.
    expect(await open.locator('img').evaluate((el, before) => el === before, openThumb)).toBe(true);
    expect(
      await rows(page)
        .first()
        .locator('img')
        .evaluate((el, before) => el === before, otherThumb)
    ).toBe(true);
  });

  test('a linha que a edição tira do filtro sai da lista, e volta na ordem (#593)', async ({
    page,
  }) => {
    const [first] = NO_DATE as [string];
    await openAcervo(page);
    const noDate = page.getByRole('button', { name: /^Sem data/ });
    await noDate.click();
    await page.locator(`[data-item="${first}"] [data-action="select"]`).click();
    await expect(dialog(page)).toBeVisible();

    const date = dialog(page).locator('[data-field="date"]');
    await date.pressSequentially('2024');
    await expect(page.locator(`[data-list] [data-item="${first}"]`)).toHaveCount(0);
    await expect(rows(page)).toHaveCount(NO_DATE.length - 1);
    await expect(noDate).toHaveText(`Sem data ${NO_DATE.length - 1}`);

    await date.fill('');
    await expect(rows(page)).toHaveCount(NO_DATE.length);
    expect(await rows(page).evaluateAll((els) => els.map((el) => el.dataset.item))).toEqual(
      NO_DATE
    );
    await expect(page.locator(`[data-item="${first}"]`)).toHaveClass(/is-selected/);
  });

  test('apagar com filtro ativo devolve o foco à próxima linha visível (#427)', async ({
    page,
  }) => {
    const [, deleted, next] = NO_DATE as [string, string, string];
    // A vizinha no catálogo tem data: fica fora do "Sem data".
    expect(NO_DATE).not.toContain(FIXTURE.order[FIXTURE.order.indexOf(deleted) + 1]);
    await openAcervo(page);
    await page.getByRole('button', { name: /^Sem data/ }).click();
    await page.locator(`[data-item="${deleted}"] [data-action="select"]`).click();
    await expect(dialog(page)).toBeVisible();

    page.once('dialog', (confirm) => void confirm.accept());
    await dialog(page).getByRole('button', { name: 'Apagar peça' }).click();
    await expect(dialog(page)).toBeHidden();
    await expect(page.locator(`[data-item="${deleted}"]`)).toHaveCount(0);
    await expect(page.locator(`[data-item="${next}"] [data-action="select"]`)).toBeFocused();
  });

  test('1440 × 900: ↑ ↓ e "Apagar peça" visíveis sem rolar, com qualquer peça', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openAcervo(page);
    for (const index of [0, FIXTURE.order.length - 1]) {
      await rows(page).nth(index).locator('[data-action="select"]').click();
      for (const name of ['Mover para cima', 'Mover para baixo', 'Apagar peça']) {
        await expect(dialog(page).getByRole('button', { name })).toBeInViewport({ ratio: 1 });
      }
      await page.keyboard.press('Escape');
    }
  });

  test('320px: a página não rola na horizontal; só a tabela rola na caixa dela', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await openAcervo(page);
    const overflow = await page.evaluate(() => {
      const doc = document.documentElement;
      const wrap = document.querySelector('[data-list]') as HTMLElement;
      return {
        page: doc.scrollWidth - doc.clientWidth,
        table: wrap.scrollWidth - wrap.clientWidth,
      };
    });
    expect(overflow.page).toBeLessThanOrEqual(0);
    expect(overflow.table).toBeGreaterThan(0);
  });

  test('a miniatura da linha e a prévia do modal carregam', async ({ page }) => {
    await openAcervo(page);

    const thumb = rows(page).first().locator('img');
    await expect(thumb).toBeVisible();
    await expect
      .poll(async () => thumb.evaluate((el) => (el as HTMLImageElement).naturalWidth))
      .toBeGreaterThan(0);

    await rows(page).first().locator('[data-action="select"]').click();
    const preview = page.locator('.dialog-form__preview img');
    await expect(preview).toBeVisible();
    await expect
      .poll(async () => preview.evaluate((el) => (el as HTMLImageElement).naturalWidth))
      .toBeGreaterThan(0);
  });
});
