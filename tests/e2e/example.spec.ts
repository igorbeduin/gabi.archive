import { expect, test } from '@playwright/test';

test('homepage should have the correct title', async ({ page }) => {
  await page.goto('/');

  await expect(page).toHaveTitle('Home | gabi.archive');
});
