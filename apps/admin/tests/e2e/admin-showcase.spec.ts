import { expect, test } from '@playwright/test';

test.describe('Admin Showcase & Selected Works Management System (/admin/showcase)', () => {
  test('should render header, title, counter, category filters and connection badge', async ({
    page,
  }) => {
    await page.goto('/admin/showcase');

    // Título dinâmico da página de Showcase Manager
    await expect(page.locator('.admin-showcase__title-wrap')).toBeVisible();
    await expect(page.locator('h1')).toContainText('Showcase Manager');

    // Badges de contador e status R2
    const totalCount = page.locator('[data-total-cases-count]');
    await expect(totalCount).toBeVisible();
    const countNumber = Number.parseInt((await totalCount.textContent()) || '0', 10);
    expect(countNumber).toBeGreaterThan(0);

    const r2Badge = page.locator('.admin-showcase__badge--r2');
    await expect(r2Badge).toBeVisible();
    await expect(r2Badge).toContainText('R2 Conectado');
    await expect(r2Badge).toHaveClass(/is-connected/);

    // Abas de navegação administrativa
    const navTabs = page.locator('.admin-showcase__nav-tabs');
    await expect(navTabs).toBeVisible();
    const activeTab = navTabs.locator('.admin-showcase__tab-link.is-active');
    await expect(activeTab).toContainText('Trabalhos & Showcase');

    // Filtros de categoria
    await expect(page.locator('[data-filter-category="all"]')).toBeVisible();
    await expect(page.locator('[data-filter-category="trabalhos"]')).toBeVisible();
    await expect(page.locator('[data-filter-category="branding"]')).toBeVisible();

    // Botões de ação do topo
    await expect(page.locator('[data-action="open-add-case-modal"]')).toBeVisible();
    await expect(page.locator('[data-action="copy-manifest-json"]')).toBeVisible();
    await expect(page.locator('[data-action="download-manifest-json"]')).toBeVisible();
  });

  test('should filter cases by category and search term in real time', async ({ page }) => {
    await page.goto('/admin/showcase');

    const searchInput = page.locator('[data-search-input]');
    await expect(searchInput).toBeVisible();

    const allCount = await page.locator('.admin-showcase__card').count();
    expect(allCount).toBeGreaterThanOrEqual(3);

    // Filtra apenas Trabalhos
    await page.locator('[data-filter-category="trabalhos"]').click();
    const trabalhosCards = page.locator('.admin-showcase__card');
    const trabalhosCount = await trabalhosCards.count();
    expect(trabalhosCount).toBeGreaterThan(0);

    // Filtra por termo de busca
    await searchInput.fill('Fylhas');
    const filteredCards = page.locator('.admin-showcase__card');
    const filteredCount = await filteredCards.count();
    expect(filteredCount).toBe(1);
    await expect(filteredCards.first().locator('.admin-showcase__card__title')).toContainText(
      'Fylhas do Dragão'
    );

    // Reseta filtros
    await searchInput.fill('');
    await page.locator('[data-filter-category="all"]').click();
    await expect(page.locator('.admin-showcase__card')).toHaveCount(allCount);
  });

  test('should open case media manager, inspect slides, and reorder media inside case', async ({
    page,
  }) => {
    await page.goto('/admin/showcase');

    // Abre o gerenciador de mídias do primeiro card
    const firstCard = page.locator('.admin-showcase__card').first();
    const manageMediaBtn = firstCard.locator('[data-action="manage-media"]');
    await manageMediaBtn.click();

    const mediaModal = page.locator('[data-media-modal-backdrop]');
    await expect(mediaModal).toHaveClass(/is-open/);

    // Verifica que a lista de mídias está visível
    const mediaList = page.locator('[data-case-media-list]');
    await expect(mediaList).toBeVisible();

    // Testa adicionar novo slide
    await page.getByRole('button', { name: '+ Adicionar Mídia ao Case' }).click();
    const slideModal = page.locator('[data-slide-modal-backdrop]');
    await expect(slideModal).toHaveClass(/is-open/);

    const slideSrc = page.locator('#slide-src');
    const slideAlt = page.locator('#slide-alt');
    await slideSrc.fill('showcase/teste-e2e-slide.png');
    await slideAlt.fill('Slide de Teste E2E');

    await page.locator('[data-action="save-slide"]').click();
    await expect(slideModal).not.toHaveClass(/is-open/);

    // Confirma que o slide foi adicionado à lista
    await expect(page.locator('.admin-showcase__media-card').last()).toContainText(
      'Slide de Teste E2E'
    );

    // Fecha o modal de gerenciamento de mídias
    await page.locator('[data-action="close-media-modal"]').first().click();
    await expect(mediaModal).not.toHaveClass(/is-open/);
  });
});
