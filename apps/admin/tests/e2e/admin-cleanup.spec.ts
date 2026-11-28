import { expect, test } from '@playwright/test';
import { getOnly } from './fixtures/read-route';

/** #60 — limpeza única dos órfãos: lista, confirma e apaga pelo prune. */
test('Limpeza lista os órfãos e só apaga depois de confirmar', async ({ page }) => {
  const orphans = ['archive/velho.jpg', 'hover/antigo.png'];
  const prunes: string[][] = [];
  await page.route(
    '**/api/media/orphans',
    getOnly((route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ orphans }),
      })
    )
  );
  await page.route('**/api/media/prune', async (route) => {
    const keys = (route.request().postDataJSON() as { keys: string[] }).keys;
    prunes.push(keys);
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ deleted: keys, kept: [], failed: [] }),
    });
  });

  await page.goto('/admin/limpeza');
  await expect(page.locator('[data-nav="limpeza"]')).toHaveClass(/is-active/);
  const pruneBtn = page.locator('[data-action="prune"]');
  await expect(pruneBtn).toBeDisabled();

  await page.locator('[data-action="scan"]').click();
  await expect(page.locator('[data-list] li')).toHaveText(orphans);
  await expect(pruneBtn).toHaveText('Apagar 2');

  // Cancelar a confirmação não apaga nada.
  page.once('dialog', (dialog) => void dialog.dismiss());
  await pruneBtn.click();
  expect(prunes).toEqual([]);

  page.once('dialog', (dialog) => void dialog.accept());
  await pruneBtn.click();
  await expect(page.locator('[data-toast]')).toContainText('2 apagado(s).');
  expect(prunes).toEqual([orphans]);
  await expect(page.locator('[data-list] li')).toHaveCount(0);
});
