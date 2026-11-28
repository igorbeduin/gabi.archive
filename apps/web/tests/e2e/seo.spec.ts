import { SITE_ORIGIN as ORIGIN } from './fixtures/site-origin';
import { expect, test } from './fixtures/test';

test.describe('SEO Structural', () => {
  test('should have basic SEO tags on homepage', async ({ page }) => {
    await page.goto('/');

    await expect(page).toHaveTitle('Home | gabi.archive');

    const canonical = page.locator('link[rel="canonical"]');
    await expect(canonical).toHaveAttribute('href', `${ORIGIN}/`);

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
    expect(imageContent).toContain('leticia-piercer-01.png');
  });

  test('case com bloco de texto: a descrição é a primeira frase do bloco (#385)', async ({
    page,
  }) => {
    // No mirror, a description do a-leste é o texto provisório; o bloco de texto vence.
    await page.goto('/showcase/a-leste');
    const first = 'Texto de exemplo do case (fixture da #348).';
    await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', first);
    await expect(page.locator('meta[property="og:description"]')).toHaveAttribute('content', first);
    await expect(page.locator('meta[name="twitter:description"]')).toHaveAttribute(
      'content',
      first
    );
    const jsonLd = JSON.parse(
      (await page.locator('script[type="application/ld+json"]').textContent()) ?? '{}'
    );
    expect(jsonLd.description).toBe(first);

    await page.goto('/en/showcase/a-leste');
    await expect(page.locator('meta[name="description"]')).toHaveAttribute(
      'content',
      'Sample case text (fixture for #348).'
    );
  });
});
