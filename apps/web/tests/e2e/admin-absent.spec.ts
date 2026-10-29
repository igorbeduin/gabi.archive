import { expect, test } from './fixtures/test';

test.describe('Public site does not serve admin', () => {
  test('/admin is not a public route', async ({ page }) => {
    const response = await page.goto('/admin');
    expect(response).toBeTruthy();
    expect(response?.status()).toBe(404);
  });
});
