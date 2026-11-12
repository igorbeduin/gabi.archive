import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { documentVersion, STALE_DOCUMENT_ERROR } from '../../src/lib/document-version';

/**
 * #130 — "Sobre e contato": os textos do `site.json` com PT e EN lado a lado.
 * O "R2" é o fixture do banco; o save manda a versão que a tela carregou
 * (`x-base-version`, #93) e o mock recusa quando ela não bate.
 */

const site = JSON.parse(
  readFileSync(new URL('../../../../packages/catalog/db/site.json', import.meta.url), 'utf8')
);

type Calls = { puts: { body: Record<string, unknown>; base: string | undefined }[] };

async function mockSiteApi(page: Page, stored: unknown = site): Promise<Calls> {
  const calls: Calls = { puts: [] };
  const current = await documentVersion(stored);
  await page.route('**/api/config/site', async (route) => {
    const request = route.request();
    if (request.method() === 'PUT') {
      const base = request.headers()['x-base-version'];
      const body = request.postDataJSON() as Record<string, unknown>;
      calls.puts.push({ body, base });
      if (base !== current) {
        await route.fulfill({
          status: 409,
          contentType: 'application/json',
          body: JSON.stringify({ error: STALE_DOCUMENT_ERROR }),
        });
        return;
      }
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
  return calls;
}

test.describe('Admin Sobre e contato (/admin/site)', () => {
  test('edits a PT field and an EN field side by side and saves them', async ({ page }) => {
    const calls = await mockSiteApi(page);
    await page.goto('/admin/site');

    await expect(page.locator('[data-admin-nav] [data-nav="site"]')).toHaveClass(/is-active/);
    await expect(page.locator('h1')).toHaveText('Sobre e contato');
    const sections = page.locator('[data-section]');
    await expect(sections).toHaveText([
      /Manifesto/,
      /Trajetória/,
      /Clientes/,
      /Rodapé/,
      /Contato/,
      /SEO/,
    ]);

    const locationPt = page.locator('[data-field="about.footer.location"]');
    const locationEn = page.locator('[data-field="about.footer.location-en"]');
    await expect(locationPt).toHaveValue('Brasília, Brasil');
    await expect(locationEn).toHaveValue('');
    await expect(locationEn).toHaveAttribute('placeholder', 'usa o PT');
    await expect(page.locator('[data-action="save"]')).toBeDisabled();

    await page.locator('[data-field="about.footer.role"]').fill('Designer & Artista');
    await locationEn.fill('Brasília, Brazil');
    await page
      .locator('[data-field="about.manifesto.0.lines-en"]')
      .fill('My work is a mix of\ndigital and analog processes.');
    await page.locator('[data-field="about.branding.2-en"]').fill('Catarine Camargo, Brazil');

    await page.locator('[data-action="save"]').click();
    await expect(page.locator('[data-toast]')).toContainText('Salvo no R2');
    await expect(page.locator('[data-action="save"]')).toBeDisabled();

    expect(calls.puts).toHaveLength(1);
    const [put] = calls.puts;
    expect(put?.base).toBe(await documentVersion(site));
    const about = put?.body.about as typeof site.about;
    expect(about.footer).toEqual({
      location: { pt: 'Brasília, Brasil', en: 'Brasília, Brazil' },
      role: 'Designer & Artista',
    });
    expect(about.manifesto[0].lines).toEqual({
      pt: site.about.manifesto[0].lines,
      en: ['My work is a mix of', 'digital and analog processes.'],
    });
    expect(about.branding).toEqual([
      "Lang'Art, Brasil",
      'Leticila Piercing, Brasil',
      { pt: 'Catarine Camargo, Brasil', en: 'Catarine Camargo, Brazil' },
      'Estúdio Portra, Brasil',
    ]);
    // O resto do documento sai como entrou.
    expect(about.clients).toEqual(site.about.clients);
    expect(put?.body.site).toEqual(site.site);
  });

  test('adds and removes trajectory jobs', async ({ page }) => {
    const calls = await mockSiteApi(page);
    await page.goto('/admin/site');
    await expect(page.locator('[data-job]')).toHaveCount(4);

    page.once('dialog', (dialog) => dialog.accept());
    await page.locator('[data-action="remove-job"][data-index="1"]').click();
    await page.locator('[data-action="add-job"]').click();
    await expect(page.locator('[data-job]')).toHaveCount(4);
    await page.locator('[data-field="about.trajectory.3.title"]').fill('Estúdio Novo');
    await page.locator('[data-field="about.trajectory.3.period"]').fill('2026-agora');
    await page.locator('[data-field="about.trajectory.3.period-en"]').fill('2026-now');

    await page.locator('[data-action="save"]').click();
    await expect(page.locator('[data-toast]')).toContainText('Salvo no R2');
    const trajectory =
      (calls.puts[0]?.body.about as typeof site.about | undefined)?.trajectory ?? [];
    expect(trajectory.map((job: { title: unknown }) => job.title)).toEqual([
      'FSB Comunicação',
      'Monumenta Comunicação',
      'Universidade Católica de Brasília',
      'Estúdio Novo',
    ]);
    expect(trajectory[3]).toEqual({
      title: 'Estúdio Novo',
      period: { pt: '2026-agora', en: '2026-now' },
      role: null,
    });
  });

  test('adds and removes list items; an empty new item is not saved', async ({ page }) => {
    const calls = await mockSiteApi(page);
    await page.goto('/admin/site');
    const branding = page.locator('[data-list-item="about.branding"]');
    await expect(branding).toHaveCount(4);

    await page
      .locator('[data-action="remove-item"][data-list="about.branding"][data-index="0"]')
      .click();
    await page.locator('[data-action="add-item"][data-list="about.branding"]').click();
    await page.locator('[data-field="about.branding.3"]').fill('Estúdio Novo, Brasil');
    await page.locator('[data-field="about.branding.3-en"]').fill('Estúdio Novo, Brazil');
    await page.locator('[data-action="add-item"][data-list="about.clients"]').click();
    await expect(branding).toHaveCount(4);

    await page.locator('[data-action="save"]').click();
    await expect(page.locator('[data-toast]')).toContainText('Salvo no R2');
    const about = calls.puts[0]?.body.about as typeof site.about | undefined;
    expect(about?.branding).toEqual([
      'Leticila Piercing, Brasil',
      'Catarine Camargo, Brasil',
      'Estúdio Portra, Brasil',
      { pt: 'Estúdio Novo, Brasil', en: 'Estúdio Novo, Brazil' },
    ]);
    expect(about?.clients).toEqual(site.about.clients);
  });

  test('edits the floating contact box data (#266)', async ({ page }) => {
    const calls = await mockSiteApi(page);
    await page.goto('/admin/site');
    const contact = page.locator('[data-section="contact"]');
    await expect(contact.locator('[data-contact-field="email"]')).toHaveValue('gabi@example.com');
    await expect(contact.locator('[data-contact-site]')).toHaveCount(1);

    await contact.locator('[data-contact-field="studioInstagram"]').fill('javascript:alert(1)');
    await page.locator('[data-action="save"]').click();
    await expect(page.locator('[data-toast]')).toContainText(
      'Confira “Instagram do estúdio” (https://instagram.com/…) no contato.'
    );
    expect(calls.puts).toHaveLength(0);

    // #288: o Instagram do archive tem a mesma recusa e aceita ficar vazio.
    await contact
      .locator('[data-contact-field="studioInstagram"]')
      .fill('https://instagram.com/PLACEHOLDER_estudio2');
    const archive = contact.locator('[data-contact-field="archiveInstagram"]');
    await expect(archive).toHaveValue('https://instagram.com/PLACEHOLDER_archive');
    await expect(contact).toContainText('Instagram do archive');
    await archive.fill('javascript:alert(1)');
    await page.locator('[data-action="save"]').click();
    await expect(page.locator('[data-toast]')).toContainText(
      'Confira “Instagram do archive” (https://instagram.com/…) no contato.'
    );
    expect(calls.puts).toHaveLength(0);
    await archive.fill('');

    await contact.locator('[data-action="add-site"]').click();
    await contact.locator('[data-contact-field="sites.1.label"]').fill('Loja');
    await contact.locator('[data-contact-field="sites.1.url"]').fill('https://example.com/loja');
    await contact.locator('[data-action="add-site"]').click();
    await page.locator('[data-action="save"]').click();
    await expect(page.locator('[data-toast]')).toContainText('Salvo no R2');

    expect(calls.puts).toHaveLength(1);
    expect(calls.puts[0]?.body.contact).toEqual({
      ...site.contact,
      studioInstagram: 'https://instagram.com/PLACEHOLDER_estudio2',
      archiveInstagram: '',
      sites: [...site.contact.sites, { label: 'Loja', url: 'https://example.com/loja' }],
    });
    expect(calls.puts[0]?.body.about).toEqual(site.about);
  });

  test('refuses a save from a stale tab', async ({ page }) => {
    const changed = { ...site, about: { ...site.about, clients: ['Outra aba, Brasil'] } };
    const calls = await mockSiteApi(page, changed);
    // A tela carregou antes da outra aba salvar.
    await page.route('**/api/config/site', async (route) => {
      if (route.request().method() === 'GET') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(site),
        });
        return;
      }
      await route.fallback();
    });
    await page.goto('/admin/site');

    await page.locator('[data-field="site.description-en"]').fill('Digital portfolio');
    await page.locator('[data-action="save"]').click();
    await expect(page.locator('[data-toast]')).toContainText('O site.json mudou em outra aba');
    expect(calls.puts).toHaveLength(1);
    await expect(page.locator('[data-action="save"]')).toBeEnabled();
  });

  test('an edit typed while saving keeps Salvar enabled', async ({ page }) => {
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route('**/api/config/site', async (route) => {
      if (route.request().method() === 'PUT') {
        await held;
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ success: true, version: 'v2' }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(site),
      });
    });
    await page.goto('/admin/site');

    await page.locator('[data-field="about.footer.role-en"]').fill('Designer');
    await page.locator('[data-action="save"]').click();
    await page.locator('[data-field="about.footer.location-en"]').fill('Brasília, Brazil');
    release();
    await expect(page.locator('[data-toast]')).toContainText('Salvo no R2');
    await expect(page.locator('[data-action="save"]')).toBeEnabled();
  });
});
