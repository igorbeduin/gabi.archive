import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseShowcaseCase } from '@gabi/catalog';
import { expect, type Page, test } from '@playwright/test';
import { documentVersion } from '../../src/lib/document-version';
import { mockCatalogApi } from './fixtures/catalog-mock';
import { getOnly } from './fixtures/read-route';

/**
 * #215 — um case listado inválido no bucket não pode travar a board do
 * Directory: ela carrega, avisa qual case e por quê, e salvar grava um case
 * válido no lugar (sobre a versão do inválido), o que destrava o reindex.
 */
const DB_DIR = join(dirname(fileURLToPath(import.meta.url)), '../../../../packages/catalog/db');

const fixture = JSON.parse(readFileSync(join(DB_DIR, 'showcase/langart.json'), 'utf8'));
// `media` com um item sem chave: o schema reprova o documento inteiro.
const invalid = { ...fixture, media: [{ type: 'image' }] };

async function serveInvalidLangart(page: Page) {
  await mockCatalogApi(page);
  expect(() => parseShowcaseCase(invalid)).toThrow();
  await page.route(
    '**/catalogs/showcase/langart.json*',
    getOnly((route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(invalid) })
    )
  );
}

test('case inválido: a board carrega, avisa e salvar grava um case válido', async ({ page }) => {
  await serveInvalidLangart(page);

  const ok = { status: 200, contentType: 'application/json', body: '{"success":true}' };
  const puts = new Map<string, { body: unknown; base: string | null }>();
  const calls: string[] = [];
  await page.route('**/api/db/reindex', async (route) => {
    calls.push('reindex');
    await route.fulfill(ok);
  });
  await page.route('**/api/showcase/*', async (route) => {
    const slug = decodeURIComponent(new URL(route.request().url()).pathname.split('/').pop() ?? '');
    if (route.request().method() === 'PUT') {
      calls.push(`PUT ${slug}`);
      puts.set(slug, {
        body: route.request().postDataJSON(),
        base: route.request().headers()['x-base-version'] ?? null,
      });
    }
    await route.fulfill(ok);
  });
  await page.route('**/api/catalogs/*', async (route) => {
    if (route.request().method() === 'PUT') {
      const name = decodeURIComponent(
        new URL(route.request().url()).pathname.split('/').pop() ?? ''
      );
      calls.push(`PUT catalog ${name}`);
      await route.fulfill(ok);
      return;
    }
    await route.fallback();
  });

  await page.goto('/admin/branding');
  await expect(page.locator('.board__error')).toHaveCount(0);
  await expect(page.locator('[data-list] tr[data-item]', { hasText: 'Langart' })).toBeVisible();
  const notice = page.locator('[data-load-notice]');
  await expect(notice).toBeVisible();
  await expect(notice).toContainText('O case de langart estava inválido (media.0');
  await expect(notice).toContainText('salvar recria um case vazio');

  const saveBtn = page.locator('[data-action="save"]');
  await expect(saveBtn).toBeEnabled();
  // Recusar a confirmação não grava nada.
  page.once('dialog', (dialog) => {
    expect(dialog.message()).toContain('case inválido de: langart');
    void dialog.dismiss();
  });
  await saveBtn.click();
  // O save desativa o botão no mesmo handler do clique, antes do primeiro
  // `await`: lido logo depois do clique (sem esperar), o botão ainda ativo
  // prova que o save nem começou. Sem isso, `calls` seria lido antes de um
  // save assíncrono chegar à rede (#227).
  expect(await saveBtn.isEnabled(), 'recusar o diálogo não pode iniciar o save').toBe(true);
  await expect(notice).toBeVisible();
  await expect(page.locator('[data-toast]')).not.toContainText('Salvo no R2');
  expect(calls).toEqual([]);

  page.once('dialog', (dialog) => void dialog.accept());
  await saveBtn.click();
  await expect(page.locator('[data-toast]')).toContainText('Salvo no R2');
  await expect(notice).toBeHidden();
  await expect(saveBtn).toBeDisabled();

  const written = puts.get('langart');
  expect(written).toBeDefined();
  const saved = parseShowcaseCase(written?.body);
  expect(saved.slug).toBe('langart');
  expect(saved.media).toEqual([]);
  // Grava sobre o documento inválido que a board leu, não sobre "não existia".
  expect(written?.base).toBe(await documentVersion(invalid));
  expect(calls).toContain('PUT catalog branding');
  expect(calls.at(-1)).toBe('reindex');
});

test('case regravado sai do aviso mesmo com o reindex falhando por outro documento', async ({
  page,
}) => {
  await serveInvalidLangart(page);
  const ok = { status: 200, contentType: 'application/json', body: '{"success":true}' };
  await page.route('**/api/db/reindex', (route) =>
    route.fulfill({
      status: 500,
      contentType: 'application/json',
      body: '{"error":"documento inválido no bucket (catalogs/showcase/outro.json)"}',
    })
  );
  await page.route('**/api/showcase/*', (route) => route.fulfill(ok));
  await page.route('**/api/catalogs/*', async (route) => {
    if (route.request().method() === 'PUT') {
      await route.fulfill(ok);
      return;
    }
    await route.fallback();
  });

  await page.goto('/admin/branding');
  const notice = page.locator('[data-load-notice]');
  await expect(notice).toBeVisible();
  page.once('dialog', (dialog) => void dialog.accept());
  await page.locator('[data-action="save"]').click();
  await expect(page.locator('[data-toast]')).toContainText('não foi atualizado');
  await expect(notice).toBeHidden();
});

test('trocar o slug de um case inválido pede a confirmação antes de apagar o antigo (#462)', async ({
  page,
}) => {
  await serveInvalidLangart(page);
  const ok = { status: 200, contentType: 'application/json', body: '{"success":true}' };
  const deletes: string[] = [];
  await page.route('**/api/db/reindex', (route) => route.fulfill(ok));
  await page.route('**/api/showcase/*', async (route) => {
    if (route.request().method() === 'DELETE') {
      deletes.push(decodeURIComponent(new URL(route.request().url()).pathname));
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

  await page.goto('/admin/branding');
  await page
    .locator('[data-list] tr[data-item]', { hasText: 'Langart' })
    .locator('[data-action="select"]')
    .click();
  await page.locator('[data-field="slug"]').fill('langart-studio');
  await page.locator('[data-project-dialog]').getByRole('button', { name: 'Concluir' }).click();

  const saveBtn = page.locator('[data-action="save"]');
  page.once('dialog', (dialog) => {
    expect(dialog.message()).toContain('case inválido de: langart');
    void dialog.dismiss();
  });
  await saveBtn.click();
  expect(await saveBtn.isEnabled(), 'recusar o diálogo não pode iniciar o save').toBe(true);
  expect(deletes).toEqual([]);

  page.once('dialog', (dialog) => void dialog.accept());
  await saveBtn.click();
  await expect(page.locator('[data-toast]')).toContainText('Salvo no R2');
  expect(deletes).toEqual(['/api/showcase/langart']);
  await expect(page.locator('[data-load-notice]')).toBeHidden();
});
