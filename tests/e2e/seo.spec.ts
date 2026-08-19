import { expect, test } from '@playwright/test';

test.describe('SEO Structural', () => {
  test('should have basic SEO tags on homepage', async ({ page }) => {
    await page.goto('/');

    await expect(page).toHaveTitle('Home | gabi.archive');

    const canonical = page.locator('link[rel="canonical"]');
    await expect(canonical).toHaveAttribute('href', 'https://gabi.archive/');

    const metaDesc = page.locator('meta[name="description"]');
    await expect(metaDesc).toHaveAttribute('content', /Portfólio digital de Gabi/);

    const ogTitle = page.locator('meta[property="og:title"]');
    await expect(ogTitle).toHaveAttribute('content', 'Home | gabi.archive');
  });

  test('should have showcase specific SEO tags', async ({ page }) => {
    await page.goto('/showcase/leticia-piercer');

    await expect(page).toHaveTitle('Leticila Piercer | gabi.archive');

    const metaDesc = page.locator('meta[name="description"]');
    await expect(metaDesc).toHaveAttribute(
      'content',
      'Identidade visual completa para estúdio de piercing.'
    );

    const ogImage = page.locator('meta[property="og:image"]');
    const imageContent = await ogImage.getAttribute('content');
    expect(imageContent).toContain('/images/showcase/leticia-piercer-01.png');
  });
});
