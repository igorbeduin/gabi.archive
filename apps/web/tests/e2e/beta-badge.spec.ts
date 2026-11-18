import { expect, type Page, test } from './fixtures/test';

/** #515: o selo "BETA" só aparece no host do beta; no build do E2E (host local), nunca. */
for (const path of ['/', '/about', '/archive', '/colagens']) {
  test(`${path}: sem selo BETA no host local`, async ({ page }) => {
    await page.goto(path);
    await expect(page.locator('[data-beta-badge]')).toHaveCount(0);
  });
}

/**
 * O host do E2E é local, então o selo é posto à mão na fileira do canto (como o `BetaBadge` o
 * renderiza no beta) para medir onde ele cai com o CSS de verdade.
 */
async function injectBadge(page: Page) {
  await page.evaluate(() => {
    const badge = document.createElement('span');
    badge.className = 'beta-badge';
    badge.dataset.betaBadge = '';
    badge.textContent = 'beta';
    document.querySelector('.global-return')?.prepend(badge);
  });
  return page.evaluate(() => {
    const box = (selector: string) =>
      document.querySelector(selector)?.getBoundingClientRect().toJSON() as DOMRect;
    return {
      badge: box('[data-beta-badge]'),
      trigger: box('.nav-trigger'),
      back: box('.return-button'),
      music: box('.global-music'),
    };
  });
}

const overlaps = (a: DOMRect, b: DOMRect) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

for (const viewport of [
  { width: 320, height: 640 },
  { width: 360, height: 640 },
  { width: 390, height: 844 },
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
]) {
  test(`selo no beta, ${viewport.width}×${viewport.height}: não cruza a flor nem desalinha a fileira`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.goto('/archive');
    const { badge, trigger, back, music } = await injectBadge(page);
    expect(overlaps(badge, trigger)).toBe(false);
    // Não passa da altura do "voltar" (a fileira não desce) e fica acima do player.
    expect(badge.top).toBeGreaterThanOrEqual(back.top - 0.5);
    expect(badge.bottom).toBeLessThanOrEqual(back.bottom + 0.5);
    expect(badge.bottom).toBeLessThanOrEqual(music.top);
    expect(badge.right).toBeLessThanOrEqual(back.left);
  });
}

test('com o menu aberto o selo sai de cena', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/archive');
  await injectBadge(page);
  const badge = page.locator('[data-beta-badge]');
  await expect(badge).toBeVisible();
  await page.evaluate(() => {
    document.body.dataset.navOpen = 'true';
  });
  await expect(badge).toBeHidden();
});
