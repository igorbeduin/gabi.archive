import { expect, test } from './fixtures/test';

async function wheelDown(page: import('@playwright/test').Page) {
  // Prefer a synthetic WheelEvent: Playwright's mouse.wheel is unreliable on
  // mobile projects, while GSAP Observer listens for wheel on `window`.
  await page.evaluate(() => {
    window.dispatchEvent(
      new WheelEvent('wheel', {
        deltaY: 120,
        bubbles: true,
        cancelable: true,
      })
    );
  });
}

/**
 * Espera o Observer do Showcase ligado (#190). A 1ª seção já vem `--active` do SSR, antes do
 * `astro:page-load` que cria o Observer: sob carga, um wheel antes disso se perdia.
 */
async function waitShowcaseBound(page: import('@playwright/test').Page) {
  await expect(page.locator('.showcase-layout')).toHaveAttribute('data-showcase-bound', 'true');
}

/**
 * A navegação por seções com Observer saiu da Home e vive no Showcase.
 * Mantemos o arquivo por compatibilidade com a suíte / hub (8.10.2).
 */
test.describe('Showcase Navigation (Observer)', () => {
  test('should navigate to next section on wheel down', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto('/showcase/leticia-piercer');
    await waitShowcaseBound(page);

    const firstSection = page.locator('.showcase-section').first();
    const secondSection = page.locator('.showcase-section').nth(1);

    await expect(firstSection).toHaveClass(/showcase-section--active/);

    await wheelDown(page);

    await expect(secondSection).toHaveClass(/showcase-section--active/, { timeout: 3000 });
    await expect(firstSection).not.toHaveClass(/showcase-section--active/);
  });

  test('should keep exactly one active section under rapid wheel events', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto('/showcase/leticia-piercer');
    await waitShowcaseBound(page);

    await wheelDown(page);
    await wheelDown(page);
    await wheelDown(page);

    await expect
      .poll(async () => page.locator('.showcase-section--active').count(), { timeout: 5000 })
      .toBe(1);

    const activeIndex = await page.evaluate(() => {
      const sections = [...document.querySelectorAll('.showcase-section')];
      return sections.findIndex((section) =>
        section.classList.contains('showcase-section--active')
      );
    });

    expect(activeIndex).toBeGreaterThanOrEqual(0);
    expect(activeIndex).toBeLessThanOrEqual(2);
  });

  /**
   * Garante que o Observer do Showcase morre no before-swap e renasce limpo:
   * um único wheel deve avançar exatamente uma seção (sem Observers empilhados).
   */
  test('should re-init a single Observer after client navigation away and back', async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto('/');
    await page.locator('.collage__nav a[href="/branding"]').click();
    await expect(page).toHaveURL(/\/branding/);
    // O ponteiro fica onde estava o link da Home, que no layout do Figma (#354) cai sobre uma
    // linha do Branding: o hover dela esconde as outras. Tira o ponteiro da lista, como faz quem
    // move o mouse até o item.
    await page.mouse.move(8, 360);

    await page.locator('a[href="/showcase/leticia-piercer"]').first().click();
    await expect(page).toHaveURL(/\/showcase\/leticia-piercer/);
    await expect(page.locator('.showcase-section').first()).toHaveClass(/showcase-section--active/);
    await waitShowcaseBound(page);

    await wheelDown(page);
    await expect(page.locator('.showcase-section').nth(1)).toHaveClass(/showcase-section--active/, {
      timeout: 4000,
    });

    // history.back → Branding (origem da navegação)
    await page.locator('#return-button').click();
    await expect(page).toHaveURL(/\/branding/);

    await page.locator('a[href="/showcase/leticia-piercer"]').first().click();
    await expect(page).toHaveURL(/\/showcase\/leticia-piercer/);
    await expect(page.locator('.showcase-section').first()).toHaveClass(/showcase-section--active/);
    await waitShowcaseBound(page);

    const firstSection = page.locator('.showcase-section').first();
    const secondSection = page.locator('.showcase-section').nth(1);
    await expect(firstSection).toHaveClass(/showcase-section--active/);

    await wheelDown(page);

    await expect(secondSection).toHaveClass(/showcase-section--active/, { timeout: 4000 });
    await expect(firstSection).not.toHaveClass(/showcase-section--active/);
    await expect(page.locator('.showcase-section--active')).toHaveCount(1);
  });
});
