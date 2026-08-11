import { expect, test } from '@playwright/test';

test.describe('Directory alignment (M6-06)', () => {
  test('Branding should align the project list to the right', async ({ page }) => {
    await page.goto('/branding');

    const section = page.locator('.directory--right');
    await expect(section).toBeVisible();
    await expect(section).toHaveCSS('align-items', 'flex-end');
  });

  test('Trabalhos should align the project list to the left', async ({ page }) => {
    await page.goto('/trabalhos');

    const section = page.locator('.directory--left');
    await expect(section).toBeVisible();
    await expect(section).toHaveCSS('align-items', 'flex-start');
  });
});

test.describe('Directory numbering (M6-06)', () => {
  test('Branding should use suffix numbers in mockup order', async ({ page }) => {
    await page.goto('/branding');

    const cards = page.locator('.video-hover-trigger');
    await expect(cards).toHaveCount(3);

    await expect(cards.nth(0).locator('.visually-hidden').first()).toHaveText('Langart');
    await expect(cards.nth(0).locator('.project-card__number')).toHaveText('.01');

    await expect(cards.nth(1).locator('.visually-hidden').first()).toHaveText('Leticila Piercer');
    await expect(cards.nth(1).locator('.project-card__number')).toHaveText('.02');

    await expect(cards.nth(2).locator('.visually-hidden').first()).toHaveText('Catarine Camargo');
    await expect(cards.nth(2).locator('.project-card__number')).toHaveText('.03');
  });

  test('Trabalhos should use prefix numbers', async ({ page }) => {
    await page.goto('/trabalhos');

    const cards = page.locator('.video-hover-trigger');
    await expect(cards.nth(0).locator('.project-card__number')).toHaveText('01.');
    await expect(cards.nth(0).locator('.visually-hidden').first()).toHaveText('Fylhas do Dragão');
    await expect(cards.nth(1).locator('.project-card__number')).toHaveText('02.');
    await expect(cards.nth(2).locator('.project-card__number')).toHaveText('03.');
  });
});

test.describe('Directory edge alignment (M6-06)', () => {
  test('Branding lines should share the same right edge', async ({ page }) => {
    await page.goto('/branding');

    const rights = await page
      .locator('.directory--right .video-hover-trigger')
      .evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().right)));

    expect(Math.abs(rights[0] - rights[1])).toBeLessThanOrEqual(1);
    expect(Math.abs(rights[1] - rights[2])).toBeLessThanOrEqual(1);
  });

  test('Trabalhos lines should share the same left edge', async ({ page }) => {
    await page.goto('/trabalhos');

    const lefts = await page
      .locator('.directory--left .video-hover-trigger')
      .evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().left)));

    expect(Math.abs(lefts[0] - lefts[1])).toBeLessThanOrEqual(1);
    expect(Math.abs(lefts[1] - lefts[2])).toBeLessThanOrEqual(1);
  });
});

test.describe('Heading hierarchy on directories (item 7.15)', () => {
  test('Branding and Trabalhos should expose an h1', async ({ page }) => {
    await page.goto('/branding');
    await expect(page.locator('h1.visually-hidden')).toHaveText('Branding');

    await page.goto('/trabalhos');
    await expect(page.locator('h1.visually-hidden')).toHaveText('Trabalhos Selecionados');
  });
});

test.describe('Showcase stubs (item 7.1)', () => {
  for (const slug of [
    'langart',
    'leticia-piercer',
    'catarine-camargo',
    'fylhas-do-dragao',
    'a-leste',
    'djs-gostosas',
  ]) {
    test(`/showcase/${slug} should return 200`, async ({ page }) => {
      const response = await page.goto(`/showcase/${slug}`);
      expect(response?.status()).toBe(200);
      await expect(page.locator('.showcase-media').first()).toBeVisible();
    });
  }
});
