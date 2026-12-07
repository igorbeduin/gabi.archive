import { readFileSync } from 'node:fs';
import { DEFAULT_SITE_COLORS } from '@gabi/catalog';
import { expect, type Page, test } from '@playwright/test';
import { documentVersion } from '../../src/lib/document-version';

/**
 * #748 — "Cores do menu" no `/admin/site`: a cor de cada item do menu da Home e a das bandejas do
 * /colagens, gravadas no campo `colors` do `site.json`. Cada item tem o seletor, o hex, a amostra do
 * rótulo em preto sobre a cor e o contraste; o save é recusado abaixo de 4,5:1 com a letra
 * `#1a1a1a`. A bandeja oferece as cores em vigor dos itens. O "R2" é o fixture do banco.
 */

const site = JSON.parse(
  readFileSync(new URL('../../../../packages/catalog/db/site.json', import.meta.url), 'utf8')
);

type Puts = Record<string, unknown>[];

async function mockSiteApi(page: Page, stored: Record<string, unknown>): Promise<Puts> {
  const puts: Puts = [];
  await page.route('**/api/config/site', async (route) => {
    const request = route.request();
    if (request.method() === 'PUT') {
      const body = request.postDataJSON() as Record<string, unknown>;
      puts.push(body);
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, version: await documentVersion(body) }),
      });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(stored),
    });
  });
  return puts;
}

const rgb = (hex: string) =>
  `rgb(${[1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)).join(', ')})`;

function colorItem(page: Page, field: string) {
  const item = page.locator(`[data-site-color-item="${field}"]`);
  return {
    item,
    picker: item.locator('input[type="color"]'),
    hex: item.locator('input[type="text"]'),
    sample: item.locator('[data-site-color-sample]'),
    hint: item.locator('[data-site-color-hint]'),
    reset: item.getByRole('button', { name: 'Usar o padrão' }),
  };
}

test.describe('Cores do menu em /admin/site (#748)', () => {
  test('lê as cores do site.json, mostra a paleta padrão no resto e salva a cor nova', async ({
    page,
  }) => {
    const puts = await mockSiteApi(page, { ...site, colors: { about: '#a8d8ea' } });
    await page.goto('/admin/site');
    const card = page.locator('section[data-section="colors"]');
    await expect(card.locator('h2')).toHaveText('Cores do menu');

    // A cor do documento.
    const about = colorItem(page, 'about');
    await expect(about.picker).toHaveValue('#a8d8ea');
    await expect(about.hex).toHaveValue('#a8d8ea');
    await expect(about.sample).toHaveText('About me');
    await expect(about.sample).toHaveCSS('background-color', rgb('#a8d8ea'));
    await expect(about.sample).toHaveCSS('color', 'rgb(26, 26, 26)');
    await expect(about.hint).toHaveText('Contraste de 11,33:1 com a letra preta.');
    await expect(about.reset).toBeEnabled();

    // Sem cor no documento: a paleta da #702, com o hex vazio e "Usar o padrão" desligado.
    const archive = colorItem(page, 'archive');
    await expect(archive.picker).toHaveValue(DEFAULT_SITE_COLORS.archive);
    await expect(archive.hex).toHaveValue('');
    await expect(archive.hex).toHaveAttribute('placeholder', DEFAULT_SITE_COLORS.archive);
    await expect(archive.reset).toBeDisabled();
    await expect(archive.hint).toHaveText(
      'Padrão da paleta: #d5d3e5. Contraste de 11,83:1 com a letra preta.'
    );

    // Pelo hex: a amostra e o seletor acompanham enquanto se digita.
    await archive.hex.fill('#F5E6A8');
    await expect(archive.sample).toHaveCSS('background-color', rgb('#f5e6a8'));
    await expect(archive.picker).toHaveValue('#f5e6a8');
    await expect(archive.hint).toHaveText('Contraste de 13,89:1 com a letra preta.');
    // Pelo seletor de cor: o hex acompanha.
    const contato = colorItem(page, 'contato');
    await contato.picker.fill('#e0e0a0');
    await expect(contato.hex).toHaveValue('#e0e0a0');
    await expect(contato.sample).toHaveCSS('background-color', rgb('#e0e0a0'));

    const save = page.locator('[data-action="save"]');
    await expect(save).toHaveText('Salvar 2 alterações');
    await save.click();
    await expect(page.locator('[data-toast]')).toContainText('Salvo no R2');
    expect(puts).toHaveLength(1);
    expect(puts[0]?.colors).toEqual({ about: '#a8d8ea', archive: '#f5e6a8', contato: '#e0e0a0' });

    // "Usar o padrão" tira a cor do documento.
    await about.reset.click();
    await expect(about.hex).toHaveValue('');
    await expect(about.picker).toHaveValue(DEFAULT_SITE_COLORS.about);
    await save.click();
    await expect.poll(() => puts.length).toBe(2);
    expect(puts[1]?.colors).toEqual({ archive: '#f5e6a8', contato: '#e0e0a0' });
  });

  test('recusa salvar uma cor com contraste abaixo de 4,5:1 com a letra preta', async ({
    page,
  }) => {
    const puts = await mockSiteApi(page, site);
    await page.goto('/admin/site');
    const branding = colorItem(page, 'branding');
    await branding.hex.fill('#6e6e6e');
    const message =
      'A cor de “Branding” (#6e6e6e) tem contraste de 3,41:1 com a letra preta; o mínimo é 4,5:1. Escolha uma cor mais clara.';
    await expect(branding.hint).toHaveText(message);
    await expect(branding.hex).toHaveAttribute('aria-invalid', 'true');

    await page.locator('[data-action="save"]').click();
    await expect(page.locator('[data-toast]')).toHaveText(message);
    await expect(page.locator('[data-toast]')).toHaveAttribute('data-state', 'error');
    expect(puts).toHaveLength(0);

    // Hex fora do formato também não salva.
    await branding.hex.fill('#12');
    await expect(branding.hint).toHaveText(
      'A cor de “Branding” precisa ser um hex de 6 algarismos, como #1a2b3c.'
    );
    await page.locator('[data-action="save"]').click();
    await expect(page.locator('[data-toast]')).toContainText('hex de 6 algarismos');
    expect(puts).toHaveLength(0);

    // Uma cor clara passa.
    await branding.hex.fill('#f0b8a0');
    await expect(branding.hex).not.toHaveAttribute('aria-invalid');
    await page.locator('[data-action="save"]').click();
    await expect(page.locator('[data-toast]')).toContainText('Salvo no R2');
    expect(puts[0]?.colors).toEqual({ branding: '#f0b8a0' });
  });

  test('a bandeja oferece as cores atuais dos itens, ou uma cor nova', async ({ page }) => {
    const puts = await mockSiteApi(page, site);
    await page.goto('/admin/site');
    const tray = colorItem(page, 'colagensTray');
    const palette = tray.item.getByRole('group', { name: 'Cores dos itens do menu' });
    const swatches = palette.getByRole('button');
    await expect(swatches).toHaveCount(6);
    // Sem cor, a bandeja usa a do About: o botão dele vem marcado.
    await expect(tray.sample).toHaveCSS('background-color', rgb(DEFAULT_SITE_COLORS.about));
    await expect(palette.getByRole('button', { pressed: true })).toHaveAccessibleName(
      'Usar a cor de “About me” (#ffc6f7)'
    );
    await expect(tray.hint).toHaveText(
      'Padrão: a cor do About me. A bandeja não leva letra: qualquer cor serve. Escolher a cor de um item grava uma cópia fixa: se o item mudar depois, a bandeja não acompanha.'
    );

    // A paleta acompanha a cor nova de um item, antes do save.
    await colorItem(page, 'archive').hex.fill('#f5e6a8');
    const archiveSwatch = palette.getByRole('button', { name: /“Archive”/ });
    await expect(archiveSwatch).toHaveAccessibleName('Usar a cor de “Archive” (#f5e6a8)');
    await expect(archiveSwatch).toHaveCSS('background-color', rgb('#f5e6a8'));

    await archiveSwatch.click();
    await expect(tray.hex).toHaveValue('#f5e6a8');
    await expect(tray.sample).toHaveCSS('background-color', rgb('#f5e6a8'));
    await expect(palette.getByRole('button', { name: /“Archive”/ })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    await page.locator('[data-action="save"]').click();
    await expect(page.locator('[data-toast]')).toContainText('Salvo no R2');
    expect(puts[0]?.colors).toEqual({ archive: '#f5e6a8', colagensTray: '#f5e6a8' });

    // Ou uma cor nova, escura de propósito: a bandeja não tem contraste mínimo.
    await tray.hex.fill('#1a1a1a');
    await expect(palette.getByRole('button', { pressed: true })).toHaveCount(0);
    await page.locator('[data-action="save"]').click();
    await expect.poll(() => puts.length).toBe(2);
    expect(puts[1]?.colors).toEqual({ archive: '#f5e6a8', colagensTray: '#1a1a1a' });
  });
});
