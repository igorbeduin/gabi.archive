import { expect, test } from '@playwright/test';

test.describe('Admin Archive Management System (/admin)', () => {
  test('should render header, title, counter and connection badge', async ({ page }) => {
    await page.goto('/admin');

    // Título dinâmico da página de administração
    await expect(page.locator('.admin-archive__title-wrap')).toBeVisible();
    await expect(page.locator('h1')).toContainText('Archive Manager');

    // Badges de contador e status R2
    const totalCount = page.locator('[data-total-count]');
    await expect(totalCount).toBeVisible();
    const countNumber = Number.parseInt((await totalCount.textContent()) || '0', 10);
    expect(countNumber).toBeGreaterThan(0);

    const r2Badge = page.locator('.admin-archive__badge--r2');
    await expect(r2Badge).toBeVisible();
    await expect(r2Badge).toContainText('R2 Conectado');
    await expect(r2Badge).toHaveClass(/is-connected/);

    // Botões de ação do topo
    await expect(page.locator('[data-action="open-add-modal"]')).toBeVisible();
    await expect(page.locator('[data-action="copy-json"]')).toBeVisible();
    await expect(page.locator('[data-action="download-json"]')).toBeVisible();
  });

  test('should filter cards via search input in real time', async ({ page }) => {
    await page.goto('/admin');

    const searchInput = page.locator('[data-search-input]');
    await expect(searchInput).toBeVisible();

    const initialCardsCount = await page.locator('.admin-archive__card').count();
    expect(initialCardsCount).toBeGreaterThan(5);

    // Digita termo de busca específico
    await searchInput.fill('Cavalo');
    const filteredCards = page.locator('.admin-archive__card');
    const filteredCount = await filteredCards.count();

    expect(filteredCount).toBeGreaterThan(0);
    expect(filteredCount).toBeLessThan(initialCardsCount);

    // Limpa a busca e restaura o grid completo
    await searchInput.fill('');
    await expect(page.locator('.admin-archive__card')).toHaveCount(initialCardsCount);
  });

  test('should open add item modal, update live tooltip preview, and validate form fields', async ({
    page,
  }) => {
    await page.goto('/admin');

    // Abre o modal de adição
    await page.locator('[data-action="open-add-modal"]').click();
    const modalBackdrop = page.locator('[data-modal-backdrop]');
    await expect(modalBackdrop).toHaveClass(/is-open/);

    const modalTitle = page.locator('[data-modal-title]');
    await expect(modalTitle).toHaveText('Adicionar Nova Foto ao Acervo');

    // Preenche os campos do formulário
    const fieldTitle = page.locator('#field-title');
    const fieldDate = page.locator('#field-date');
    const fieldId = page.locator('#field-id');

    await fieldTitle.fill('Zine E2E Special Test');
    await fieldDate.fill('2026');
    await fieldId.fill('ph-e2e-special-test');

    // Verifica se a prévia interativa em tempo real da tooltip atualiza
    const mockTitle = page.locator('[data-mock-title]');
    const mockDate = page.locator('[data-mock-date]');
    await expect(mockTitle).toHaveText('Zine E2E Special Test.');
    await expect(mockDate).toHaveText('2026,');

    // Fecha o modal pelo botão cancelar
    await page.locator('[data-action="close-modal"]').first().click();
    await expect(modalBackdrop).not.toHaveClass(/is-open/);
  });

  test('should allow reordering items with move up and move down buttons', async ({ page }) => {
    await page.goto('/admin');

    const secondCard = page.locator('.admin-archive__card').nth(1);

    const secondTitle = await secondCard.locator('.admin-archive__card__title').textContent();

    // Clica para mover o 2º item para cima
    const moveUpBtn = secondCard.locator('[data-action="move-up"]');
    await moveUpBtn.click();

    // Verifica que a ordem foi invertida
    const newFirstTitle = await page
      .locator('.admin-archive__card')
      .first()
      .locator('.admin-archive__card__title')
      .textContent();
    expect(newFirstTitle).toBe(secondTitle);

    // Toast de confirmação exibido
    const toast = page.locator('[data-toast]');
    await expect(toast).toHaveClass(/is-visible/);
  });
});
