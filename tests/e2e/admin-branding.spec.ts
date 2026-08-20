import { expect, test } from '@playwright/test';

test.describe('Admin Branding Management System (/admin/branding)', () => {
  test('should render header, title, counter, nav tabs and connection badge', async ({ page }) => {
    await page.goto('/admin/branding');

    // Título dinâmico da página de Branding Manager
    await expect(page.locator('.admin-branding__title-wrap')).toBeVisible();
    await expect(page.locator('h1')).toContainText('Branding Manager');

    // Badges de contador e status R2
    const totalCount = page.locator('[data-total-count]');
    await expect(totalCount).toBeVisible();
    const countNumber = Number.parseInt((await totalCount.textContent()) || '0', 10);
    expect(countNumber).toBeGreaterThan(0);

    const r2Badge = page.locator('.admin-branding__badge--r2');
    await expect(r2Badge).toBeVisible();
    await expect(r2Badge).toContainText('R2 Conectado');
    await expect(r2Badge).toHaveClass(/is-connected/);

    // Abas de navegação administrativa
    const navTabs = page.locator('.admin-branding__nav-tabs');
    await expect(navTabs).toBeVisible();
    const activeTab = navTabs.locator('.admin-branding__tab-link.is-active');
    await expect(activeTab).toContainText('Branding');

    // Botões de ação do topo
    await expect(page.locator('[data-action="open-add-modal"]')).toBeVisible();
    await expect(page.locator('[data-action="copy-json"]')).toBeVisible();
    await expect(page.locator('[data-action="download-json"]')).toBeVisible();
  });

  test('should filter branding cards via search input in real time', async ({ page }) => {
    await page.goto('/admin/branding');

    const searchInput = page.locator('[data-search-input]');
    await expect(searchInput).toBeVisible();

    const initialCardsCount = await page.locator('.admin-branding__card').count();
    expect(initialCardsCount).toBeGreaterThanOrEqual(3);

    // Digita termo de busca específico
    await searchInput.fill('Langart');
    const filteredCards = page.locator('.admin-branding__card');
    const filteredCount = await filteredCards.count();

    expect(filteredCount).toBe(1);
    await expect(filteredCards.first().locator('.admin-branding__card__title')).toHaveText(
      'Langart'
    );

    // Limpa a busca e restaura o grid completo
    await searchInput.fill('');
    await expect(page.locator('.admin-branding__card')).toHaveCount(initialCardsCount);
  });

  test('should open add case modal, simulate hover preview, and validate form fields', async ({
    page,
  }) => {
    await page.goto('/admin/branding');

    // Abre o modal de adição
    await page.locator('[data-action="open-add-modal"]').click();
    const modalBackdrop = page.locator('[data-modal-backdrop]');
    await expect(modalBackdrop).toHaveClass(/is-open/);

    const modalTitle = page.locator('[data-modal-title]');
    await expect(modalTitle).toHaveText('Adicionar Novo Case de Branding');

    // Preenche os campos do formulário
    const fieldTitle = page.locator('#field-title');
    const fieldSlug = page.locator('#field-slug');
    const fieldId = page.locator('#field-id');

    await fieldTitle.fill('Estúdio Aurora');
    await expect(fieldSlug).toHaveValue('est-dio-aurora');
    await expect(fieldId).toHaveValue('est-dio-aurora');

    // Verifica se a prévia interativa em tempo real da marca atualiza
    const mockTitle = page.locator('[data-mock-title]');
    await expect(mockTitle).toHaveText('Estúdio Aurora');

    // Fecha o modal pelo botão cancelar
    await page.locator('[data-action="close-modal"]').first().click();
    await expect(modalBackdrop).not.toHaveClass(/is-open/);
  });

  test('should allow reordering branding cases with move up and move down buttons', async ({
    page,
  }) => {
    await page.goto('/admin/branding');

    const cards = page.locator('.admin-branding__card');
    const secondCard = cards.nth(1);
    const secondTitle = await secondCard.locator('.admin-branding__card__title').textContent();

    // Clica para mover o 2º item para cima
    const moveUpBtn = secondCard.locator('[data-action="move-up"]');
    await moveUpBtn.click();

    // Verifica que a ordem foi invertida
    const newFirstTitle = await page
      .locator('.admin-branding__card')
      .first()
      .locator('.admin-branding__card__title')
      .textContent();
    expect(newFirstTitle).toBe(secondTitle);

    // Toast de confirmação exibido
    const toast = page.locator('[data-toast]');
    await expect(toast).toHaveClass(/is-visible/);
  });
});
