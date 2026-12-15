import { readFileSync } from 'node:fs';
import { DEFAULT_SITE_COLORS } from '@gabi/catalog';
import { expect, type Page, test } from '@playwright/test';
import { getOnly } from './fixtures/read-route';

/**
 * #849 — "Copiar" o hex das cores no `/admin/site`: cada cor do menu (e a das bandejas) e cada cor
 * dos brilhinhos tem um botão que copia o hex em vigor para a área de transferência e avisa no
 * toast. Os botões "Usar a cor de …" da bandeja continuam como antes. O "R2" é o fixture do banco,
 * só no GET (#651): o teste não salva.
 */

const site = JSON.parse(
  readFileSync(new URL('../../../../packages/catalog/db/site.json', import.meta.url), 'utf8')
);

async function mockSiteGet(page: Page, stored: Record<string, unknown>): Promise<void> {
  await page.route(
    '**/api/config/site',
    getOnly((route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(stored) })
    )
  );
}

/** Esvazia a área de transferência, para o hex lido depois ser o do clique. */
async function clearClipboard(page: Page): Promise<void> {
  await page.evaluate(() => navigator.clipboard.writeText(''));
}

const readClipboard = (page: Page) => page.evaluate(() => navigator.clipboard.readText());

test.describe('Copiar o hex das cores em /admin/site (#849)', () => {
  test.beforeEach(async ({ context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  });

  test('copia o hex de uma cor do menu, a do documento e a da paleta padrão, pelo mouse e pelo teclado', async ({
    page,
  }) => {
    await mockSiteGet(page, { ...site, colors: { about: '#8e1d6e' } });
    await page.goto('/admin/site');
    const toast = page.locator('[data-toast]');
    const live = page.locator('[data-toast-live="board"]');

    // A cor gravada no documento.
    const copyAbout = page.getByRole('button', { name: 'Copiar o hex de “About me”' });
    await expect(copyAbout).toHaveText('Copiar');
    await clearClipboard(page);
    await copyAbout.click();
    await expect.poll(() => readClipboard(page)).toBe('#8e1d6e');
    await expect(toast).toHaveText('Copiado: #8e1d6e');
    await expect(live).toHaveText('Copiado: #8e1d6e');

    // Sem cor no documento: o padrão da paleta, a cor que o site usa. Pelo teclado.
    const copyArchive = page.getByRole('button', { name: 'Copiar o hex de “Archive”' });
    await clearClipboard(page);
    await copyArchive.focus();
    await page.keyboard.press('Enter');
    await expect.poll(() => readClipboard(page)).toBe(DEFAULT_SITE_COLORS.archive);
    await expect(toast).toHaveText(`Copiado: ${DEFAULT_SITE_COLORS.archive}`);

    // Digitando um hex novo, o "Copiar" passa a copiar a cor nova; sem salvar.
    await page.locator('[data-site-color="archive"][type="text"]').fill('#F5E6A8');
    await clearClipboard(page);
    await copyArchive.click();
    await expect.poll(() => readClipboard(page)).toBe('#f5e6a8');

    // A bandeja também tem o seu, e os botões "Usar a cor de …" continuam usando a cor do item.
    const trayHex = page.locator('[data-site-color="colagensTray"][type="text"]');
    const fromArchive = page.getByRole('button', { name: 'Usar a cor de “Archive” (#f5e6a8)' });
    await fromArchive.click();
    await expect(trayHex).toHaveValue('#f5e6a8');
    await expect(fromArchive).toHaveAttribute('aria-pressed', 'true');
    await clearClipboard(page);
    await page.getByRole('button', { name: 'Copiar o hex de “Bandejas do /colagens”' }).click();
    await expect.poll(() => readClipboard(page)).toBe('#f5e6a8');
  });

  test('copia o hex de cada cor dos brilhinhos, inclusive a do padrão (a cor do About)', async ({
    page,
  }) => {
    await mockSiteGet(page, {
      ...site,
      colors: { about: '#8e1d6e' },
      sparkles: {
        colors: ['#d5d3e5', '#123456'],
        gradient: false,
        radius: 3,
        mix: true,
        mixEvery: 4,
        mixScale: 2.5,
      },
    });
    await page.goto('/admin/site');
    const toast = page.locator('[data-toast]');

    await clearClipboard(page);
    await page.getByRole('button', { name: 'Copiar o hex da cor 2 dos brilhinhos' }).click();
    await expect.poll(() => readClipboard(page)).toBe('#123456');
    await expect(toast).toHaveText('Copiado: #123456');

    // "Usar o padrão" volta à cor do About: o "Copiar" da linha copia ela.
    await page.locator('[data-action="sparkles-default"]').click();
    await clearClipboard(page);
    await page.getByRole('button', { name: 'Copiar o hex da cor 1 dos brilhinhos' }).click();
    await expect.poll(() => readClipboard(page)).toBe('#8e1d6e');
  });
});
