import { expect, type Page, test } from '@playwright/test';

/** 16×16 JPEG so hover decode is deterministic in CI (no R2). */
const HOVER_JPEG_FIXTURE = Buffer.from(
  '/9j/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAAQABADASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAj/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAAAP/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AJ/AB//Z',
  'base64'
);

async function mockHoverImages(page: Page) {
  await page.route('**/hover/*.jpg*', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'image/jpeg',
      body: HOVER_JPEG_FIXTURE,
      headers: {
        'Access-Control-Allow-Origin': '*',
      },
    });
  });
}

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

test.describe('Directory sibling hide on hover', () => {
  for (const path of ['/branding', '/trabalhos'] as const) {
    test(`${path}: hovering one title hides siblings without collapsing layout`, async ({
      page,
    }) => {
      await mockHoverImages(page);
      await page.goto(path);

      const cards = page.locator('.video-hover-trigger');
      await expect(cards).toHaveCount(3);

      const restBox = await cards.nth(1).boundingBox();
      expect(restBox?.height).toBeGreaterThan(0);

      await cards.nth(0).hover();

      await expect(cards.nth(0)).toHaveCSS('visibility', 'visible');
      await expect(cards.nth(1)).toHaveCSS('visibility', 'hidden');
      await expect(cards.nth(2)).toHaveCSS('visibility', 'hidden');

      const hiddenBox = await cards.nth(1).boundingBox();
      expect(hiddenBox?.height).toBeGreaterThan(0);
      expect(Math.abs((hiddenBox?.y ?? 0) - (restBox?.y ?? 0))).toBeLessThan(2);

      const bg = page.locator('#global-bg-video');
      await expect
        .poll(async () => bg.evaluate((el: HTMLImageElement) => el.naturalWidth))
        .toBeGreaterThan(0);
      await expect
        .poll(async () => bg.evaluate((el) => Number(getComputedStyle(el).opacity)))
        .toBeGreaterThan(0);

      await page.mouse.move(2, 2);

      await expect
        .poll(async () => {
          return page.evaluate(() => {
            const sibling = document.querySelectorAll('.video-hover-trigger')[1];
            const bg = document.getElementById('global-bg-video');
            if (!(sibling instanceof HTMLElement) || !bg) {
              return 'missing';
            }
            const fading = Number(getComputedStyle(bg).opacity) > 0.01;
            const siblingVis = getComputedStyle(sibling).visibility;
            if (fading && siblingVis !== 'hidden') {
              return 'siblings-visible-during-fade';
            }
            if (!fading && siblingVis !== 'visible') {
              return 'waiting';
            }
            return 'ok';
          });
        })
        .toBe('ok');

      await expect(cards.nth(1)).toHaveCSS('visibility', 'visible');
      await expect(cards.nth(2)).toHaveCSS('visibility', 'visible');
      await expect(page.locator('#global-bg-video')).toHaveCSS('opacity', '0');
    });
  }

  test('failed hover image does not fade in and unblocks siblings on leave', async ({ page }) => {
    await page.route('**/hover/*.jpg*', async (route) => {
      await route.fulfill({ status: 404, body: 'missing' });
    });
    await page.goto('/branding');

    const cards = page.locator('.video-hover-trigger');
    const bg = page.locator('#global-bg-video');
    const fadeOut = page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          window.addEventListener('video-fade-out-complete', () => resolve(), { once: true });
        })
    );

    await cards.nth(0).hover();
    await fadeOut;

    await expect
      .poll(async () => bg.evaluate((el) => Number(getComputedStyle(el).opacity)))
      .toBe(0);
    await expect
      .poll(async () => bg.evaluate((el: HTMLImageElement) => el.getAttribute('src')))
      .toBeNull();

    await page.mouse.move(2, 2);
    await expect(cards.nth(1)).toHaveCSS('visibility', 'visible');
    await expect(cards.nth(2)).toHaveCSS('visibility', 'visible');
  });

  test('re-hover mid-fade keeps siblings hidden for the new item', async ({ page }) => {
    await mockHoverImages(page);
    await page.goto('/branding');

    const cards = page.locator('.video-hover-trigger');
    await cards.nth(0).hover();
    await expect(cards.nth(1)).toHaveCSS('visibility', 'hidden');

    await page.mouse.move(2, 2);
    await cards.nth(1).hover();

    await expect(cards.nth(1)).toHaveCSS('visibility', 'visible');
    await expect(cards.nth(0)).toHaveCSS('visibility', 'hidden');
    await expect(cards.nth(2)).toHaveCSS('visibility', 'hidden');
  });

  test('reduced motion restores siblings once the background is gone', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await mockHoverImages(page);
    await page.goto('/branding');

    const cards = page.locator('.video-hover-trigger');
    await cards.nth(0).hover();
    await expect(cards.nth(1)).toHaveCSS('visibility', 'hidden');

    await page.mouse.move(2, 2);

    await expect
      .poll(async () => {
        return page.evaluate(() => {
          const sibling = document.querySelectorAll('.video-hover-trigger')[1];
          const bg = document.getElementById('global-bg-video');
          if (!(sibling instanceof HTMLElement) || !bg) {
            return 'missing';
          }
          const fading = Number(getComputedStyle(bg).opacity) > 0.01;
          const siblingVis = getComputedStyle(sibling).visibility;
          if (fading && siblingVis !== 'hidden') {
            return 'siblings-visible-during-fade';
          }
          if (!fading && siblingVis !== 'visible') {
            return 'waiting';
          }
          return 'ok';
        });
      })
      .toBe('ok');
  });

  test('keyboard focus should keep siblings visible so Tab still reaches them', async ({
    page,
  }) => {
    await mockHoverImages(page);
    await page.goto('/branding');

    const cards = page.locator('.video-hover-trigger');
    await cards.nth(0).focus();

    await expect(cards.nth(1)).toHaveCSS('visibility', 'visible');
    await expect(cards.nth(2)).toHaveCSS('visibility', 'visible');

    const bg = page.locator('#global-bg-video');
    await expect
      .poll(async () => bg.evaluate((el: HTMLImageElement) => el.naturalWidth))
      .toBeGreaterThan(0);
    await expect
      .poll(async () => bg.evaluate((el) => Number(getComputedStyle(el).opacity)))
      .toBeGreaterThan(0);

    await page.keyboard.press('Tab');
    await expect(cards.nth(1)).toBeFocused();

    await cards.nth(1).evaluate((el) => (el as HTMLElement).blur());
    await expect
      .poll(async () => bg.evaluate((el) => Number(getComputedStyle(el).opacity)))
      .toBe(0);
  });
});

test.describe('Return button contrast on directory hover', () => {
  test('should switch voltar to light text on a dark hover (langart)', async ({ page }) => {
    await page.goto('/branding');

    const btn = page.locator('#return-button');
    await expect(btn).not.toHaveAttribute('data-hover-bg');

    await page.locator('.video-hover-trigger').first().hover();

    await expect(btn).toHaveAttribute('data-hover-bg', 'dark', { timeout: 4000 });
    await expect(btn).toHaveClass(/return-button--on-dark/);
    await expect(btn).toHaveCSS('color', 'rgb(245, 245, 240)');
  });

  test('should keep voltar dark on a light hover (leticia)', async ({ page }) => {
    await page.goto('/branding');

    const btn = page.locator('#return-button');
    await page.locator('.video-hover-trigger').nth(1).hover();

    await expect(btn).toHaveAttribute('data-hover-bg', 'light', { timeout: 4000 });
    await expect(btn).not.toHaveClass(/return-button--on-dark/);
  });

  test('should restore voltar after leaving hover', async ({ page }) => {
    await page.goto('/branding');

    const btn = page.locator('#return-button');
    await page.locator('.video-hover-trigger').first().hover();
    await expect(btn).toHaveAttribute('data-hover-bg', 'dark', { timeout: 4000 });

    await page.mouse.move(2, 2);
    await expect(btn).not.toHaveAttribute('data-hover-bg', { timeout: 2000 });
    await expect(btn).not.toHaveClass(/return-button--on-dark/);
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
