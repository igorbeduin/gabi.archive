import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

/**
 * axe-core smoke on the main routes (M5-03 / hub 7.18).
 * Serious + critical violations fail the suite.
 */
const ROUTES = [
  '/',
  '/about',
  '/contato',
  '/archive',
  '/branding',
  '/trabalhos',
  '/colagens',
  '/showcase/leticia-piercer',
];

test.describe('Accessibility (axe-core)', () => {
  for (const route of ROUTES) {
    test(`should have no serious/critical axe violations on ${route}`, async ({ page }) => {
      await page.goto(route, { waitUntil: 'domcontentloaded' });
      await page.waitForLoadState('networkidle');
      await page.evaluate(() => document.fonts.ready);

      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze();

      const blocking = results.violations.filter(
        (v) => v.impact === 'critical' || v.impact === 'serious'
      );

      expect(blocking, JSON.stringify(blocking, null, 2)).toEqual([]);
    });
  }
});
