import { settleHome } from './fixtures/settle';
import { expect, test } from './fixtures/test';

test.describe('Home TextComposition hint', () => {
  test('debug shows the copy HUD on the hint', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('gabi-debug', '0');
    });
    await page.goto('/');
    await settleHome(page);

    const hud = page.locator('[data-text-composition="hint"] [data-text-composition-hud]');
    await expect(hud).toBeHidden();

    await page.locator('#home-debug-toggle').click();
    await expect(page.locator('#home-container')).toHaveAttribute('data-debug-active', 'true');
    await expect(hud).toBeVisible();
    await expect(
      page.locator('[data-text-composition="hint"] [data-text-composition-text]')
    ).toBeVisible();
    await expect(
      page.locator('[data-text-composition="hint"] [data-text-composition-family]')
    ).toBeVisible();

    const overlap = await page.evaluate(() => {
      const drag = document.querySelector<HTMLElement>(
        '[data-home-section="hint"] [data-home-section-drag]'
      );
      const navDrag = document.querySelector<HTMLElement>(
        '[data-home-section="nav"] [data-home-section-drag]'
      );
      const sectionHud = document.querySelector<HTMLElement>(
        '[data-home-section="hint"] [data-home-section-hud]'
      );
      const textHud = document.querySelector<HTMLElement>(
        '[data-text-composition="hint"] [data-text-composition-hud]'
      );
      const italic = document.querySelector<HTMLElement>('[data-text-composition-italic]');
      if (!drag || !navDrag || !sectionHud || !textHud || !italic) {
        return null;
      }
      const a = drag.getBoundingClientRect();
      const nav = navDrag.getBoundingClientRect();
      const b = sectionHud.getBoundingClientRect();
      const c = textHud.getBoundingClientRect();
      const i = italic.getBoundingClientRect();
      const hits = (x: DOMRect, y: DOMRect) =>
        x.left < y.right && x.right > y.left && x.top < y.bottom && x.bottom > y.top;
      const topAtItalic = document.elementFromPoint(i.left + i.width / 2, i.top + i.height / 2);
      return {
        coversDrag: hits(a, c),
        coversNavDrag: hits(nav, c),
        coversSectionHud: hits(b, c),
        italicNotCoveredByNav: Boolean(topAtItalic?.closest('[data-text-composition-hud]')),
      };
    });
    expect(overlap).not.toBeNull();
    expect(overlap?.coversDrag).toBe(false);
    expect(overlap?.coversNavDrag).toBe(false);
    expect(overlap?.coversSectionHud).toBe(false);
    expect(overlap?.italicNotCoveredByNav).toBe(true);
  });

  test('hint paragraph reflects stored texts.hint on load', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('gabi-debug', '1');
      localStorage.setItem(
        'gabi:home-collage',
        JSON.stringify({
          v: 1,
          items: {},
          texts: {
            hint: {
              id: 'hint',
              text: 'Olá do storage',
              textSize: 'lg',
              fontWeight: 'bold',
              fontFamily: 'display',
              italic: true,
            },
          },
        })
      );
    });
    await page.goto('/');
    await settleHome(page);

    const composition = page.locator('[data-text-composition="hint"]');
    await expect(composition.locator('[data-text-composition-body]')).toHaveText('Olá do storage');
    await expect(composition).toHaveAttribute('data-text-size', 'lg');
    await expect(composition).toHaveAttribute('data-font-weight', 'bold');
    await expect(composition).toHaveAttribute('data-font-family', 'display');
    await expect(composition).toHaveAttribute('data-italic', 'true');
    await expect(composition.locator('[data-text-composition-text]')).toHaveValue('Olá do storage');
    await expect(composition.locator('[data-text-composition-family]')).toHaveValue('display');
  });

  // #347: os sinais da dica seguem o Figma (tela TELA INICIAL), em PT e em EN.
  test('hint shows the Figma signs in PT and EN', async ({ page }) => {
    const body = page.locator('[data-text-composition="hint"] [data-text-composition-body]');
    await page.goto('/');
    await settleHome(page);
    await expect(body).toHaveText('(˚｡* Fique à vontade para explorar todas as sessões ˚｡*)');

    await page.goto('/en');
    await settleHome(page);
    await expect(body).toHaveText('(˚｡* Feel free to explore every section ˚｡*)');
  });

  test('a layout saved with the old default hint shows the new signs', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.addInitScript(() => {
      localStorage.setItem(
        'gabi:home-collage',
        JSON.stringify({
          v: 1,
          items: {},
          texts: {
            hint: {
              id: 'hint',
              text: '(° ｡ * Fique à vontade para explorar todas as sessões * ｡ °)',
              textSize: 'lg',
              fontWeight: 'regular',
              fontFamily: 'body',
              italic: false,
            },
          },
        })
      );
    });
    await page.goto('/');
    await settleHome(page);

    const composition = page.locator('[data-text-composition="hint"]');
    await expect(composition.locator('[data-text-composition-body]')).toHaveText(
      '(˚｡* Fique à vontade para explorar todas as sessões ˚｡*)'
    );
    await expect(composition).toHaveAttribute('data-text-size', 'lg');
    expect(errors).toEqual([]);
  });
});
