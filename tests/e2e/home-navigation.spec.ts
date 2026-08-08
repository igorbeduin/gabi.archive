import { expect, test } from '@playwright/test';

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

test.describe('Home Navigation (Observer)', () => {
  test('should navigate to next section on wheel down', async ({ page }) => {
    // GSAP Observer is disabled under prefers-reduced-motion.
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto('/');

    const firstSection = page.locator('.home-section').first();
    const secondSection = page.locator('.home-section').nth(1);

    await expect(firstSection).toHaveClass(/home-section--active/);

    await wheelDown(page);

    await expect(secondSection).toHaveClass(/home-section--active/, { timeout: 3000 });
    await expect(firstSection).not.toHaveClass(/home-section--active/);
  });

  test('should keep exactly one active section under rapid wheel events', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto('/');

    await wheelDown(page);
    await wheelDown(page);
    await wheelDown(page);

    await expect
      .poll(async () => page.locator('.home-section--active').count(), { timeout: 5000 })
      .toBe(1);

    const activeIndex = await page.evaluate(() => {
      const sections = [...document.querySelectorAll('.home-section')];
      return sections.findIndex((section) => section.classList.contains('home-section--active'));
    });

    expect(activeIndex).toBeGreaterThanOrEqual(0);
    expect(activeIndex).toBeLessThanOrEqual(2);
  });

  /**
   * Garante que o Observer da Home morre no before-swap e renasce limpo ao
   * voltar: um único wheel deve avançar exatamente uma seção (sem Observers
   * empilhados da visita anterior).
   */
  test('should re-init a single Observer after client navigation away and back', async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto('/');

    await wheelDown(page);
    await expect(page.locator('.home-section').nth(1)).toHaveClass(/home-section--active/, {
      timeout: 3000,
    });

    // Após o wheel a seção 1 (com o rodapé) não está visível — clique real
    // falha. dispatchEvent no link da colagem ainda aciona o ClientRouter.
    await page.locator('.collage__nav a[href="/about"]').dispatchEvent('click');
    await expect(page).toHaveURL(/\/about/);

    // Mesmo truque do nav-menu.spec: único href="/" é o ReturnButton (oculto).
    await page.locator('#return-button').dispatchEvent('click');
    await expect(page).toHaveURL(/\/$/);

    const firstSection = page.locator('.home-section').first();
    const secondSection = page.locator('.home-section').nth(1);
    await expect(firstSection).toHaveClass(/home-section--active/);

    await wheelDown(page);

    await expect(secondSection).toHaveClass(/home-section--active/, { timeout: 3000 });
    await expect(firstSection).not.toHaveClass(/home-section--active/);
    await expect(page.locator('.home-section--active')).toHaveCount(1);
  });
});
