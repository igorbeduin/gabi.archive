import { readFileSync } from 'node:fs';
import { ABOUT_CLIENTS_MAX, CONTACT_LINKS_MAX, CONTACT_SITE_LABEL_MAX } from '@gabi/catalog';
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
    // Só os cartões: o `<body>` também tem `data-section` (o nome da tela, #541).
    const sections = page.locator('section[data-section]');
    await expect(sections).toHaveText([
      /Manifesto/,
      /Trajetória/,
      /Clientes/,
      /Rodapé/,
      /Contato/,
      /Cores do menu/,
      /Brilhinhos/,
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
    // Estado do toast (#403).
    await expect(page.locator('[data-toast]')).toHaveAttribute('data-state', 'success');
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

  test('cartões por seção: edita um cliente, adiciona outro e salva (#414)', async ({ page }) => {
    const calls = await mockSiteApi(page);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/admin/site');

    // Coluna de cartões brancos de até 760px, um por seção, com o título h2.
    const cards = page.locator('[data-site-form] > section');
    await expect(cards).toHaveCount(8);
    await expect(cards.locator('> h2')).toHaveText([
      'Manifesto',
      'Trajetória',
      'Clientes e branding',
      'Rodapé',
      'Contato',
      'Cores do menu',
      'Brilhinhos',
      'SEO',
    ]);
    await expect(cards.first()).toHaveCSS('background-color', 'rgb(255, 255, 255)');
    const width = await page.locator('[data-site-form]').evaluate((el) => el.clientWidth);
    expect(width).toBeLessThanOrEqual(760);
    await expect(page.locator('[data-section="seo"]')).toContainText(
      'Aparece no Google e quando o link é compartilhado.'
    );

    // Salvar no cabeçalho e a barra de estado no pé, com o R2.
    const save = page.locator('.board__toolbar [data-action="save"]');
    const status = page.locator('.board__statusbar [data-save-status]');
    await expect(save).toHaveText('Salvar');
    await expect(save).toBeDisabled();
    await expect(page.locator('.board__statusbar [data-r2-status]')).toHaveText('R2 conectado');
    await expect(status).toHaveText('Sem alterações.');

    // Clientes em grade, cada um com o X de tirar (aria-label), e "Adicionar cliente" no fim.
    const lists = page.locator('[data-section="lists"]');
    const clients = lists.locator('[data-list-item="about.clients"]');
    await expect(clients).toHaveCount(site.about.clients.length);
    await expect(lists.getByRole('button', { name: 'Tirar cliente 1', exact: true })).toBeVisible();
    const [first, second] = await clients.evaluateAll((items) =>
      items.slice(0, 2).map((item) => item.getBoundingClientRect().top)
    );
    expect(first).toBe(second);
    // Campo estreito (decisão do dono, #467): o EN embaixo do PT mesmo onde caberia ao lado.
    const [pt, en] = await clients
      .first()
      .locator('input')
      .evaluateAll((inputs) => inputs.map((input) => input.getBoundingClientRect().top));
    expect(en).toBeGreaterThan(pt ?? Number.POSITIVE_INFINITY);

    await page.locator('[data-field="about.clients.0"]').fill('ABDI, Brasil (editado)');
    await expect(save).toHaveText('Salvar 1 alteração');
    await lists.getByRole('button', { name: 'Adicionar cliente' }).click();
    const added = `about.clients.${site.about.clients.length}`;
    await expect(page.locator(`[data-field="${added}"]`)).toBeFocused();
    await page.locator(`[data-field="${added}"]`).fill('Cliente Novo, Brasil');
    await page.locator(`[data-field="${added}-en"]`).fill('Cliente Novo, Brazil');
    await expect(save).toHaveText('Salvar 2 alterações');
    await expect(status).toHaveText('2 alterações não salvas');

    await save.click();
    await expect(page.locator('[data-toast]')).toContainText('Salvo no R2');
    await expect(save).toBeDisabled();
    await expect(status).toHaveText('Alterações salvas.');

    expect(calls.puts).toHaveLength(1);
    const body = calls.puts[0]?.body as typeof site;
    expect(body.about.clients).toEqual([
      'ABDI, Brasil (editado)',
      ...site.about.clients.slice(1),
      { pt: 'Cliente Novo, Brasil', en: 'Cliente Novo, Brazil' },
    ]);
    // O resto do documento sai como entrou.
    expect({ ...body, about: { ...body.about, clients: [] }, updatedAt: '' }).toEqual({
      ...site,
      about: { ...site.about, clients: [] },
      updatedAt: '',
    });
  });

  test('390px: sem rolagem lateral, barra do pé na tela e o X ao lado dos campos (#467)', async ({
    page,
  }) => {
    await mockSiteApi(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/admin/site');
    await expect(page.locator('[data-site-form] > section')).toHaveCount(8);

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    expect(overflow).toBeLessThanOrEqual(0);
    await expect(page.locator('.board__statusbar [data-save-status]')).toBeInViewport({
      ratio: 1,
    });

    // "Outros sites": rótulo, link e o X na mesma linha, os três dentro do cartão.
    const row = await page.locator('[data-contact-site="0"]').evaluate((item) => {
      const card = item.closest('section')?.getBoundingClientRect();
      const [label, link, remove] = [...item.children].map((el) => el.getBoundingClientRect());
      return { card, label, link, remove };
    });
    if (!row.card || !row.label || !row.link || !row.remove) {
      throw new Error('linha do site do contato incompleta');
    }
    expect(row.link.left).toBeGreaterThanOrEqual(row.label.right);
    expect(row.remove.left).toBeGreaterThanOrEqual(row.link.right);
    expect(row.remove.right).toBeLessThanOrEqual(row.card.right);
    expect(Math.abs(row.remove.bottom - row.link.bottom)).toBeLessThan(1);
    expect(row.remove.width).toBeGreaterThanOrEqual(44);

    // Rolando até o fim, a barra do pé continua na tela.
    await page.getByRole('button', { name: 'Tirar site 1' }).scrollIntoViewIfNeeded();
    await expect(page.locator('.board__statusbar [data-save-status]')).toBeInViewport({
      ratio: 1,
    });
  });

  test('no máximo 42 clientes: o "Adicionar cliente" desliga com o aviso e o save recusa acima (#596)', async ({
    page,
  }) => {
    const limit = `No máximo ${ABOUT_CLIENTS_MAX} clientes: mais que isso não cabe na página Sobre.`;
    const withClients = (count: number) => ({
      ...site,
      about: {
        ...site.about,
        clients: Array.from({ length: count }, (_, i) => `Cliente ${i + 1}, Brasil`),
      },
    });
    const lists = page.locator('[data-section="lists"]');
    const add = lists.getByRole('button', { name: 'Adicionar cliente' });
    const warning = lists.locator('[data-clients-limit]');
    const clients = lists.locator('[data-list-item="about.clients"]');
    // A região viva do aviso (#630), fora do formulário redesenhado: existe desde a montagem.
    const live = page.locator('[data-limit-live="lists"]');

    // Um abaixo do limite: dá para adicionar, sem aviso. O que chega ao limite desliga o botão.
    await mockSiteApi(page, withClients(ABOUT_CLIENTS_MAX - 1));
    await page.goto('/admin/site');
    await expect(clients).toHaveCount(ABOUT_CLIENTS_MAX - 1);
    await expect(add).toBeEnabled();
    await expect(warning).toHaveCount(0);
    await expect(live).toHaveAttribute('aria-live', 'polite');
    await expect(live).toHaveText('');
    await add.click();
    await expect(clients).toHaveCount(ABOUT_CLIENTS_MAX);
    await expect(add).toBeDisabled();
    await expect(warning).toHaveText(limit);
    await expect(live).toHaveText(limit);
    await expect(add).toHaveAttribute('aria-describedby', 'site-clients-limit');
    // O branding não tem limite.
    await expect(lists.getByRole('button', { name: 'Adicionar branding' })).toBeEnabled();

    // Um `site.json` que já chega acima do limite (o schema não o impõe): aviso, botão desligado
    // e o save recusado com a mesma mensagem, sem PUT, até tirar o excedente.
    await page.unrouteAll();
    const calls = await mockSiteApi(page, withClients(ABOUT_CLIENTS_MAX + 1));
    await page.goto('/admin/site');
    await expect(clients).toHaveCount(ABOUT_CLIENTS_MAX + 1);
    await expect(add).toBeDisabled();
    await expect(warning).toHaveText(limit);
    await page.locator('[data-field="about.footer.role-en"]').fill('Designer');
    await page.locator('[data-action="save"]').click();
    await expect(page.locator('[data-toast]')).toHaveText(limit);
    await expect(page.locator('[data-toast]')).toHaveAttribute('data-state', 'error');
    expect(calls.puts).toHaveLength(0);
    await expect(page.locator('[data-action="save"]')).toBeEnabled();

    await lists.getByRole('button', { name: `Tirar cliente ${ABOUT_CLIENTS_MAX + 1}` }).click();
    await expect(clients).toHaveCount(ABOUT_CLIENTS_MAX);
    await page.locator('[data-action="save"]').click();
    await expect(page.locator('[data-toast]')).toContainText('Salvo no R2');
    expect(calls.puts).toHaveLength(1);
    const saved = calls.puts[0]?.body.about as typeof site.about | undefined;
    expect(saved?.clients).toHaveLength(ABOUT_CLIENTS_MAX);
  });

  test(`no máximo ${CONTACT_LINKS_MAX} contatos: o "Adicionar site" desliga com o aviso, e rótulo longo é recusado (#630, #714)`, async ({
    page,
  }) => {
    const limit = `No máximo ${CONTACT_LINKS_MAX} contatos, somando Instagrams, sites e e-mail: mais que isso não cabe na página Contato.`;
    // Só o Instagram pessoal (com mais de um, o limite é outro) e o e-mail: 2 contatos e os sites.
    const withSites = (count: number) => ({
      ...site,
      contact: {
        ...site.contact,
        archiveInstagram: '',
        studioInstagram: '',
        sites: Array.from({ length: count }, (_, i) => ({
          label: `Site ${i + 1}`,
          url: `https://example.com/site_${i + 1}`,
        })),
      },
    });
    const full = CONTACT_LINKS_MAX - 2;
    const contact = page.locator('[data-section="contact"]');
    const add = contact.getByRole('button', { name: 'Adicionar site' });
    const warning = contact.locator('[data-contacts-limit]');
    const sites = contact.locator('[data-contact-site]');
    const save = page.locator('[data-action="save"]');
    const toast = page.locator('[data-toast]');
    // A região viva dos avisos do contato, fora do formulário redesenhado: existe desde a montagem.
    const live = page.locator('[data-limit-live="contact"]');

    // Um abaixo do limite: dá para adicionar, sem aviso. O 9º contato desliga o botão.
    const calls = await mockSiteApi(page, withSites(full - 1));
    await page.goto('/admin/site');
    await expect(sites).toHaveCount(full - 1);
    await expect(add).toBeEnabled();
    await expect(warning).toHaveCount(0);
    await expect(live).toHaveAttribute('aria-live', 'polite');
    await expect(live).toHaveText('');
    await add.click();
    await expect(sites).toHaveCount(full);
    await expect(add).toBeDisabled();
    await expect(warning).toHaveText(limit);
    await expect(add).toHaveAttribute('aria-describedby', 'site-contacts-limit');
    await expect(live).toHaveText(limit);

    // Esvaziar o Instagram libera uma vaga; preenchê-lo de novo desliga o botão. O foco fica no
    // campo: digitar não redesenha a tela.
    const instagram = contact.locator('[data-contact-field="instagram"]');
    await instagram.fill('');
    await expect(instagram).toBeFocused();
    await expect(add).toBeEnabled();
    await expect(warning).toHaveCount(0);
    await expect(live).toHaveText('');
    await instagram.fill(site.contact.instagram);
    await expect(instagram).toBeFocused();
    await expect(add).toBeDisabled();
    await expect(warning).toHaveText(limit);
    await expect(live).toHaveText(limit);

    // Rótulo acima do limite de caracteres: aviso no campo e save recusado, sem PUT.
    const label = contact.locator(`[data-contact-field="sites.${full - 1}.label"]`);
    const labelLimit = `O rótulo do site ${full} passa de ${CONTACT_SITE_LABEL_MAX} caracteres: mais que isso não cabe na página Contato.`;
    const labelWarning = contact.locator(`[data-site-label-limit="${full - 1}"]`);
    await label.fill('a'.repeat(CONTACT_SITE_LABEL_MAX));
    await expect(label).toBeFocused();
    await contact
      .locator(`[data-contact-field="sites.${full - 1}.url"]`)
      .fill('https://example.com/novo');
    await expect(labelWarning).toHaveCount(0);
    await label.fill('a'.repeat(CONTACT_SITE_LABEL_MAX + 1));
    await expect(label).toBeFocused();
    await expect(labelWarning).toHaveText(labelLimit);
    // Na ordem da tela: o aviso do rótulo (na linha do site) e o dos contatos (no fim).
    await expect(live).toHaveText(`${labelLimit} ${limit}`);
    await expect(label).toHaveAttribute('aria-invalid', 'true');
    await expect(label).toHaveAttribute('aria-describedby', `site-label-limit-${full - 1}`);
    await save.click();
    await expect(toast).toHaveText(labelLimit);
    await expect(toast).toHaveAttribute('data-state', 'error');
    expect(calls.puts).toHaveLength(0);

    // No limite, o save entra.
    await label.fill('a'.repeat(CONTACT_SITE_LABEL_MAX));
    await expect(label).toBeFocused();
    await expect(labelWarning).toHaveCount(0);
    await expect(live).toHaveText(limit);
    await expect(label).not.toHaveAttribute('aria-invalid', 'true');
    await save.click();
    await expect(toast).toContainText('Salvo no R2');
    expect(calls.puts).toHaveLength(1);
    const saved = calls.puts[0]?.body.contact as typeof site.contact | undefined;
    expect(saved?.sites).toHaveLength(full);
    expect(saved?.sites.at(-1)?.label).toBe('a'.repeat(CONTACT_SITE_LABEL_MAX));

    // Um `site.json` que já chega acima do limite (o schema não o impõe): aviso, botão desligado
    // e o save recusado com a mesma mensagem, sem PUT.
    await page.unrouteAll();
    const over = await mockSiteApi(page, withSites(full + 1));
    await page.goto('/admin/site');
    await expect(sites).toHaveCount(full + 1);
    await expect(add).toBeDisabled();
    await expect(warning).toHaveText(limit);
    await page.locator('[data-field="about.footer.role-en"]').fill('Designer');
    await save.click();
    await expect(toast).toHaveText(limit);
    expect(over.puts).toHaveLength(0);
  });

  test('com mais de um Instagram o limite de contatos é o mesmo, com o mesmo aviso (#714)', async ({
    page,
  }) => {
    const limit = `No máximo ${CONTACT_LINKS_MAX} contatos, somando Instagrams, sites e e-mail: mais que isso não cabe na página Contato.`;
    // O Instagram pessoal, o do archive se `archive`, o e-mail e `count` sites.
    const withSites = (count: number, archive: boolean) => ({
      ...site,
      contact: {
        ...site.contact,
        archiveInstagram: archive ? site.contact.archiveInstagram : '',
        studioInstagram: '',
        sites: Array.from({ length: count }, (_, i) => ({
          label: `Site ${i + 1}`,
          url: `https://example.com/site_${i + 1}`,
        })),
      },
    });
    const contact = page.locator('[data-section="contact"]');
    const add = contact.getByRole('button', { name: 'Adicionar site' });
    const warning = contact.locator('[data-contacts-limit]');
    const save = page.locator('[data-action="save"]');
    const toast = page.locator('[data-toast]');

    // Um Instagram, o e-mail e 4 sites: 6 contatos, cabe mais. Preencher o 2º Instagram chega aos
    // 7 do limite: o botão desliga com o mesmo aviso de sempre; esvaziá-lo religa.
    const sites = CONTACT_LINKS_MAX - 3;
    await mockSiteApi(page, withSites(sites, false));
    await page.goto('/admin/site');
    await expect(add).toBeEnabled();
    await expect(warning).toHaveCount(0);
    const live = page.locator('[data-limit-live="contact"]');
    const archive = contact.locator('[data-contact-field="archiveInstagram"]');
    await archive.fill(site.contact.archiveInstagram);
    await expect(archive).toBeFocused();
    await expect(add).toBeDisabled();
    await expect(warning).toHaveText(limit);
    await expect(add).toHaveAttribute('aria-describedby', 'site-contacts-limit');
    await expect(live).toHaveText(limit);
    await archive.fill('');
    await expect(archive).toBeFocused();
    await expect(add).toBeEnabled();
    await expect(warning).toHaveCount(0);
    await expect(live).toHaveText('');

    // Um `site.json` com dois Instagrams e 8 contatos: aviso e save recusado sem PUT; tirando um
    // site, o save entra.
    await page.unrouteAll();
    const calls = await mockSiteApi(page, withSites(sites + 1, true));
    await page.goto('/admin/site');
    await expect(add).toBeDisabled();
    await expect(warning).toHaveText(limit);
    await page.locator('[data-field="about.footer.role-en"]').fill('Designer');
    await save.click();
    await expect(toast).toHaveText(limit);
    await expect(toast).toHaveAttribute('data-state', 'error');
    expect(calls.puts).toHaveLength(0);
    await contact.getByRole('button', { name: `Tirar site ${sites + 1}` }).click();
    await save.click();
    await expect(toast).toContainText('Salvo no R2');
    expect(calls.puts).toHaveLength(1);
    const saved = calls.puts[0]?.body.contact as typeof site.contact | undefined;
    expect(saved?.sites).toHaveLength(sites);
    expect(saved?.archiveInstagram).toBe(site.contact.archiveInstagram);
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

  test('rótulo de cada Instagram e do e-mail em PT e EN, com o limite de caracteres (#714)', async ({
    page,
  }) => {
    const labeled = {
      ...site,
      contact: { ...site.contact, studioInstagramLabel: { pt: 'Estúdio', en: 'Studio' } },
    };
    const calls = await mockSiteApi(page, labeled);
    await page.goto('/admin/site');
    const contact = page.locator('[data-section="contact"]');
    const save = page.locator('[data-action="save"]');
    const toast = page.locator('[data-toast]');
    const live = page.locator('[data-limit-live="contact"]');
    const field = (name: string) => contact.locator(`[data-field="contact.${name}"]`);

    // O rótulo gravado aparece em cada idioma; os que o site.json não tem, vazios.
    await expect(contact).toContainText('Instagram pessoal: rótulo');
    await expect(contact).toContainText('Rótulo vazio usa o nome padrão da página.');
    await expect(field('studioInstagramLabel')).toHaveValue('Estúdio');
    await expect(field('studioInstagramLabel-en')).toHaveValue('Studio');
    for (const name of ['instagramLabel', 'archiveInstagramLabel', 'emailLabel']) {
      await expect(field(name)).toHaveValue('');
      await expect(field(`${name}-en`)).toHaveValue('');
      await expect(field(`${name}-en`)).toHaveAttribute('placeholder', 'usa o PT');
    }
    await expect(save).toBeDisabled();

    // Acima do limite, em qualquer idioma: aviso embaixo do par, campo inválido e save sem PUT.
    const limit = `O rótulo de “E-mail” passa de ${CONTACT_SITE_LABEL_MAX} caracteres: mais que isso não cabe na página Contato.`;
    const warning = contact.locator('[data-contact-label-limit="contact.emailLabel"]');
    const emailEn = field('emailLabel-en');
    await emailEn.fill('a'.repeat(CONTACT_SITE_LABEL_MAX + 1));
    await expect(emailEn).toBeFocused();
    await expect(warning).toHaveText(limit);
    await expect(emailEn).toHaveAttribute('aria-invalid', 'true');
    await expect(emailEn).toHaveAttribute('aria-describedby', 'contact.emailLabel-limit');
    await expect(field('emailLabel')).not.toHaveAttribute('aria-invalid', 'true');
    await expect(live).toHaveText(limit);
    // O aviso sobrevive ao redesenho da tela (adicionar e tirar um site).
    await contact.getByRole('button', { name: 'Adicionar site' }).click();
    await expect(warning).toHaveText(limit);
    await expect(emailEn).toHaveAttribute('aria-invalid', 'true');
    await contact.getByRole('button', { name: 'Tirar site 2' }).click();
    await save.click();
    await expect(toast).toHaveText(limit);
    await expect(toast).toHaveAttribute('data-state', 'error');
    expect(calls.puts).toHaveLength(0);

    // No limite, o aviso some e o save grava PT e EN de cada rótulo, sem tocar nos outros campos.
    await emailEn.fill('Mail');
    await expect(warning).toHaveCount(0);
    await expect(emailEn).not.toHaveAttribute('aria-invalid', 'true');
    await expect(live).toHaveText('');
    await field('instagramLabel').fill('@s2gabi');
    // EN só de espaços fica vazio: a página EN usa o PT do admin, não o padrão (ADR 013). A
    // `/en/contato` com `{ pt: '@s2gabi' }` mostrando "@s2gabi" é o E2E #714 do site.
    await field('instagramLabel-en').fill('   ');
    await field('studioInstagramLabel-en').fill('');
    // Sem as pontas e em NFC: o "o" + acento composto vira "ó", e o rótulo fica com 14 caracteres,
    // no limite (15 em NFD, que seria recusado sem a normalização).
    const nfd = '  Portfo\u0301lio Gabi  ';
    expect([...nfd.trim()]).toHaveLength(CONTACT_SITE_LABEL_MAX + 1);
    await field('archiveInstagramLabel').fill(nfd);
    await expect(contact.locator('[data-contact-label-limit]')).toHaveCount(0);
    await expect(save).toHaveText(/4/);
    await save.click();
    await expect(toast).toContainText('Salvo no R2');
    expect(calls.puts).toHaveLength(1);
    expect(calls.puts[0]?.body.contact).toEqual({
      ...site.contact,
      instagramLabel: '@s2gabi',
      archiveInstagramLabel: 'Portfólio Gabi',
      studioInstagramLabel: { pt: 'Estúdio' },
      emailLabel: { pt: '', en: 'Mail' },
    });
    expect(calls.puts[0]?.body.about).toEqual(site.about);
    const saved = calls.puts[0]?.body.contact as { archiveInstagramLabel?: string } | undefined;
    const archiveLabel = saved?.archiveInstagramLabel;
    expect(archiveLabel).toBe('Portfólio Gabi'.normalize('NFC'));
    expect([...(archiveLabel ?? '')]).toHaveLength(CONTACT_SITE_LABEL_MAX);
  });

  test('o @ do estúdio com 14 caracteres entra e 15 são recusados (#779)', async ({
    page,
  }, testInfo) => {
    const calls = await mockSiteApi(page);
    await page.goto('/admin/site');
    const contact = page.locator('[data-section="contact"]');
    const save = page.locator('[data-action="save"]');
    const toast = page.locator('[data-toast]');
    const studio = contact.locator('[data-field="contact.studioInstagramLabel"]');
    const warning = contact.locator('[data-contact-label-limit="contact.studioInstagramLabel"]');
    const limit =
      'O rótulo de “Instagram do estúdio” passa de 14 caracteres: mais que isso não cabe na página Contato.';

    // 15 caracteres: aviso no campo e save recusado, sem PUT.
    await studio.fill('@s2studio______');
    await expect(warning).toHaveText(limit);
    await expect(studio).toHaveAttribute('aria-invalid', 'true');
    await save.click();
    await expect(toast).toHaveText(limit);
    await expect(toast).toHaveAttribute('data-state', 'error');
    expect(calls.puts).toHaveLength(0);

    // O @ real, com 5 sublinhados (14 caracteres): sem aviso, e o save grava.
    await studio.fill('@s2studio_____');
    await expect(warning).toHaveCount(0);
    await expect(studio).not.toHaveAttribute('aria-invalid', 'true');
    await save.click();
    await expect(toast).toContainText('Salvo no R2');
    expect(calls.puts).toHaveLength(1);
    const saved = calls.puts[0]?.body.contact as { studioInstagramLabel?: unknown } | undefined;
    expect(saved?.studioInstagramLabel).toBe('@s2studio_____');
    // O campo no meio da tela, longe da barra fixa do pé.
    await studio.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await testInfo.attach('admin-s2studio', {
      body: await page.screenshot(),
      contentType: 'image/png',
    });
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
    // Estado do toast (#403).
    await expect(page.locator('[data-toast]')).toHaveAttribute('data-state', 'error');
    expect(calls.puts).toHaveLength(1);
    await expect(page.locator('[data-action="save"]')).toBeEnabled();
  });

  test('o toast é uma região viva educada fixa: o estado muda, a politeness não (#403)', async ({
    page,
  }) => {
    // O mock guarda a versão do primeiro GET: o 1º save entra, o 2º é recusado (outra aba).
    await mockSiteApi(page);
    await page.goto('/admin/site');
    const toast = page.locator('[data-toast]');
    // Quem fala é a região fixa fora do popover (#579); o popover é só o que se vê.
    const live = page.locator('[data-toast-live="board"]');
    // Desde o carregamento: o VoiceOver e o JAWS guardam a politeness de quando registraram a região.
    await expect(live).toHaveAttribute('role', 'status');
    await expect(live).toHaveAttribute('aria-live', 'polite');
    await expect(toast).toHaveAttribute('aria-hidden', 'true');

    await page.locator('[data-field="site.description-en"]').fill('Digital portfolio');
    await page.locator('[data-action="save"]').click();
    await expect(toast).toContainText('Salvo no R2');
    await expect(live).toContainText('Salvo no R2');
    await expect(toast).toHaveAttribute('data-state', 'success');
    await expect(live).toHaveAttribute('aria-live', 'polite');

    await page.locator('[data-field="site.description-en"]').fill('Digital portfolio, again');
    await page.locator('[data-action="save"]').click();
    await expect(toast).toContainText('O site.json mudou em outra aba');
    await expect(live).toContainText('O site.json mudou em outra aba');
    await expect(toast).toHaveAttribute('data-state', 'error');
    await expect(live).toHaveAttribute('aria-live', 'polite');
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
