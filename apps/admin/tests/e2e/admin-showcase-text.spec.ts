import { SHOWCASE_TEXT_MAX_LENGTH, SHOWCASE_TEXT_TITLE_MAX_LENGTH } from '@gabi/catalog';
import { expect, type Page, test } from '@playwright/test';
import { mockCatalogApi } from './fixtures/catalog-mock';

/**
 * #348 / ADR 017 — o modal do projeto (#412) cria, edita (PT e EN), reordena e apaga blocos de texto junto
 * com as mídias. O fixture de A Leste tem: imagem → texto → imagem → ficha técnica.
 */
const ok = { status: 200, contentType: 'application/json', body: '{"success":true}' };

type SavedItem = { type: string; text?: unknown; title?: unknown; src?: string };

test('Trabalhos: edita, reordena, apaga e cria blocos de texto do case', async ({ page }) => {
  await mockCatalogApi(page);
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

  await page.goto('/admin/trabalhos');
  await page
    .locator('[data-list] tr[data-item]', { hasText: 'A Leste' })
    .locator('[data-action="select"]')
    .click();

  const rows = page.locator('[data-media-list] [data-media-index]');
  await expect(rows).toHaveCount(4);
  await expect(page.locator('[data-media-text]')).toHaveCount(2);
  await expect(page.locator('[data-field="text-body"][data-index="1"]')).toHaveValue(
    /^Texto de exemplo do case/
  );
  await expect(page.locator('[data-field="text-title"][data-index="3"]')).toHaveValue(
    'FICHA TÉCNICA'
  );
  // O primeiro item não sobe e o último não desce.
  await expect(page.locator('[data-action="move-media-up"][data-index="0"]')).toBeDisabled();
  await expect(page.locator('[data-action="move-media-down"][data-index="3"]')).toBeDisabled();

  // Reordena: a ficha técnica sobe uma posição (imagem → texto → ficha → imagem).
  await page.locator('[data-action="move-media-up"][data-index="3"]').click();
  await expect(page.locator('[data-field="text-title"][data-index="2"]')).toHaveValue(
    'FICHA TÉCNICA'
  );

  // Apaga o primeiro texto (imagem → ficha → imagem).
  await page.locator('[data-action="remove-media"][data-index="1"]').click();
  await expect(rows).toHaveCount(3);

  // Cria um bloco novo no fim e escreve PT e EN.
  await page.locator('[data-action="add-text"]').click();
  await expect(rows).toHaveCount(4);
  await page.locator('[data-field="text-body"][data-index="3"]').fill('Novo bloco\n\nSegundo');
  await page.locator('[data-field="text-body-en"][data-index="3"]').fill('New block');
  await page.locator('[data-field="text-title"][data-index="3"]').fill('Sobre');

  await page.getByRole('button', { name: 'Concluir' }).click();
  await page.locator('[data-action="save"]').click();
  await expect(page.locator('[data-toast]')).toContainText('Salvo no R2');

  const media = cases['a-leste'].media;
  expect(media.map((item) => item.type)).toEqual(['image', 'text', 'image', 'text']);
  expect(media[1].title).toEqual({ pt: 'FICHA TÉCNICA', en: 'CREDITS' });
  expect(media[3]).toEqual({
    type: 'text',
    title: 'Sobre',
    text: { pt: 'Novo bloco\n\nSegundo', en: 'New block' },
  });
});

/**
 * Cola `text` no campo como a Gabi faria: área de transferência e Ctrl+V (`insertFromPaste`).
 * Antes, esvazia o toast, para o aviso conferido depois ser o desta colagem.
 */
async function paste(page: Page, selector: string, text: string) {
  await page.evaluate((value) => {
    const toast = document.querySelector('[data-toast]');
    if (toast) {
      toast.textContent = '';
    }
    return navigator.clipboard.writeText(value);
  }, text);
  const field = page.locator(selector);
  await field.focus();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.press('ControlOrMeta+V');
}

test('Trabalhos: contador dos campos do bloco de texto e aviso ao colar acima do limite (#474)', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await mockCatalogApi(page);
  await page.goto('/admin/trabalhos');
  await page
    .locator('[data-list] tr[data-item]', { hasText: 'A Leste' })
    .locator('[data-action="select"]')
    .click();

  const body = page.locator('[data-field="text-body"][data-index="1"]');
  const title = page.locator('[data-field="text-title-en"][data-index="3"]');
  const toast = page.locator('[data-toast]');
  const cut = 'Texto colado cortado no limite.';

  // O contador é a descrição acessível do campo e acompanha o que se digita.
  const typed = 'Texto curto';
  await body.fill(typed);
  await expect(body).toHaveAccessibleDescription(`${typed.length} / ${SHOWCASE_TEXT_MAX_LENGTH}`);
  await expect(toast).not.toContainText(cut);

  // Colado acima do limite: o navegador corta no maxlength, o contador mostra o limite e o
  // toast avisa (EN e PT, título e texto).
  await paste(
    page,
    '[data-field="text-body"][data-index="1"]',
    'a'.repeat(SHOWCASE_TEXT_MAX_LENGTH + 50)
  );
  await expect(body).toHaveValue('a'.repeat(SHOWCASE_TEXT_MAX_LENGTH));
  await expect(page.locator('#text-body-1-count')).toHaveText(
    `${SHOWCASE_TEXT_MAX_LENGTH} / ${SHOWCASE_TEXT_MAX_LENGTH}`
  );
  await expect(toast).toContainText(cut);
  await expect(toast).toHaveClass(/is-visible/);

  await paste(
    page,
    '[data-field="text-title-en"][data-index="3"]',
    'b'.repeat(SHOWCASE_TEXT_TITLE_MAX_LENGTH + 1)
  );
  await expect(title).toHaveValue('b'.repeat(SHOWCASE_TEXT_TITLE_MAX_LENGTH));
  await expect(title).toHaveAccessibleDescription(
    `${SHOWCASE_TEXT_TITLE_MAX_LENGTH} / ${SHOWCASE_TEXT_TITLE_MAX_LENGTH}`
  );
  await expect(toast).toContainText(cut);

  // Colado dentro do limite: contador atualizado, sem aviso.
  await paste(page, '[data-field="text-title-en"][data-index="3"]', 'CREDITS');
  await expect(title).toHaveAccessibleDescription(`7 / ${SHOWCASE_TEXT_TITLE_MAX_LENGTH}`);
  await expect(toast).not.toContainText(cut);
});
