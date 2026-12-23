import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures/test';

/**
 * #713 — na `/contato`, o "Email" não abre mais o programa de e-mail (`mailto:`): abre, logo abaixo
 * do link e na própria página, uma caixinha rosa (o rosa da página, `$color-bg-pink`), de cantos
 * retos e letra preta, com o endereço selecionável e um botão de copiar que avisa que copiou. Não é
 * a caixa flutuante da #540. O endereço vem do `site.json` do fixture (`gabi@example.com`). Desde a
 * #776, o botão é só um ícone, com o nome no `aria-label` (as medidas, o giro e a área de toque
 * estão em `contato-email-inclinada.spec.ts`).
 */

const ADDRESS = 'gabi@example.com';
const PINK = 'rgb(255, 198, 247)';
const BLACK = 'rgb(0, 0, 0)';
const STRINGS = {
  pt: {
    path: '/contato',
    copy: 'Copiar e-mail',
    copied: 'Copiado!',
    selected: 'Endereço selecionado.',
  },
  en: { path: '/en/contato', copy: 'Copy email', copied: 'Copied!', selected: 'Address selected.' },
} as const;
const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
];

const bounds = async (locator: Locator) =>
  (await locator.boundingBox()) as { x: number; y: number; width: number; height: number };
const trigger = (page: Page) => page.locator('[data-contact-link="email"]');
const box = (page: Page) => page.locator('[data-contact-email-box]');

test.describe('/contato: o Email abre a caixinha rosa com o endereço (#713)', () => {
  for (const s of Object.values(STRINGS)) {
    for (const viewport of VIEWPORTS) {
      test(`${s.path} em ${viewport.width} × ${viewport.height}: clique abre a caixinha abaixo do link, sem mailto`, async ({
        page,
      }) => {
        await page.setViewportSize(viewport);
        await page.goto(s.path);
        // Nada de `mailto:` na página.
        await expect(page.locator('a[href^="mailto:"]')).toHaveCount(0);
        await expect(box(page)).toBeHidden();

        await trigger(page).click();
        expect(new URL(page.url()).pathname).toBe(s.path);
        await expect(box(page)).toBeVisible();
        await expect(box(page).locator('[data-contact-email-address]')).toHaveText(ADDRESS);

        // Rosa da página, cantos retos, letra preta.
        await expect(box(page)).toHaveCSS('background-color', PINK);
        await expect(box(page)).toHaveCSS('border-radius', '0px');
        await expect(box(page)).toHaveCSS('color', BLACK);
        // O endereço é selecionável.
        const address = box(page).locator('[data-contact-email-address]');
        expect(await address.evaluate((el) => getComputedStyle(el).userSelect)).not.toBe('none');
        expect(
          await address.evaluate((el) => {
            const range = document.createRange();
            range.selectNodeContents(el);
            const selection = window.getSelection() as Selection;
            selection.removeAllRanges();
            selection.addRange(range);
            return selection.toString();
          })
        ).toBe(ADDRESS);

        // Logo abaixo do link, dentro da tela, e não fixa (não é a caixa flutuante da #540).
        const link = await bounds(trigger(page));
        const rect = await bounds(box(page));
        expect(rect.y, 'começa abaixo do meio do link').toBeGreaterThan(link.y + link.height / 2);
        expect(rect.y - (link.y + link.height), 'colada no link').toBeLessThan(48);
        expect(rect.x < link.x + link.width && rect.x + rect.width > link.x, 'sob o link').toBe(
          true
        );
        expect(rect.x).toBeGreaterThanOrEqual(0);
        expect(rect.y).toBeGreaterThanOrEqual(0);
        expect(rect.x + rect.width).toBeLessThanOrEqual(viewport.width);
        expect(rect.y + rect.height).toBeLessThanOrEqual(viewport.height);
        expect(await box(page).evaluate((el) => getComputedStyle(el).position)).not.toBe('fixed');

        // O botão de copiar está na caixinha, no idioma da página.
        await expect(box(page).getByRole('button', { name: s.copy })).toBeVisible();

        // Clicar de novo fecha.
        await trigger(page).click();
        await expect(box(page)).toBeHidden();
      });
    }

    test(`${s.path}: teclado abre (Enter/Espaço) e fecha (Esc) a caixinha e devolve o foco`, async ({
      page,
    }) => {
      await page.goto(s.path);
      await trigger(page).focus();
      await page.keyboard.press('Enter');
      await expect(box(page)).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(box(page)).toBeHidden();
      await expect(trigger(page)).toBeFocused();

      await page.keyboard.press('Space');
      await expect(box(page)).toBeVisible();
      // Tab vai ao botão de copiar; o Esc de lá fecha e volta ao Email.
      await page.keyboard.press('Tab');
      await expect(box(page).getByRole('button', { name: s.copy })).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(box(page)).toBeHidden();
      await expect(trigger(page)).toBeFocused();

      await page.keyboard.press('Space');
      await expect(box(page)).toBeVisible();
      await page.keyboard.press('Space');
      await expect(box(page)).toBeHidden();
    });

    test(`${s.path}: copiar põe o endereço no clipboard e avisa`, async ({
      page,
      context,
      browserName,
    }) => {
      // As permissões de clipboard e o `readText` só existem no Chromium: nos outros navegadores,
      // confere o aviso (com ou sem a permissão, um dos dois avisos sai).
      const chromium = browserName === 'chromium';
      if (chromium) {
        await context.grantPermissions(['clipboard-read', 'clipboard-write']);
      }
      await page.goto(s.path);
      await trigger(page).click();
      const status = box(page).getByRole('status');
      await expect(status).toHaveText('');
      await box(page).getByRole('button', { name: s.copy }).click();
      if (chromium) {
        await expect(status).toHaveText(s.copied);
        expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(ADDRESS);
      } else {
        await expect(status).toHaveText(new RegExp(`^(${s.copied}|${s.selected})$`));
      }
      // Fechar limpa o aviso.
      await page.keyboard.press('Escape');
      await trigger(page).click();
      await expect(status).toHaveText('');
    });
  }

  test('sem a API de clipboard, copiar seleciona o endereço', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
    });
    await page.goto('/contato');
    await trigger(page).click();
    await box(page).getByRole('button', { name: STRINGS.pt.copy }).click();
    expect(await page.evaluate(() => window.getSelection()?.toString())).toBe(ADDRESS);
    await expect(box(page).getByRole('status')).toHaveText(STRINGS.pt.selected);
  });

  test('Esc fecha a caixinha aberta pelo mouse, mesmo com o foco fora dela', async ({ page }) => {
    await page.goto('/contato');
    await trigger(page).click();
    await expect(box(page)).toBeVisible();
    // Como no Safari, em que o clique não dá foco ao `<summary>`.
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('Escape');
    await expect(box(page)).toBeHidden();
    await expect(trigger(page)).toBeFocused();
  });

  // Celular em retrato, com a flor embaixo (#903): a caixinha sobe ou rola até ficar acima dela.
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 320, height: 568 },
    { width: 320, height: 480 },
  ]) {
    test(`em ${viewport.width} × ${viewport.height}, a caixinha aberta fica acima da flor do menu (#903)`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      await page.goto('/contato');
      await trigger(page).click();
      await expect(box(page)).toBeVisible();
      const flower = await bounds(page.locator('#nav-trigger'));
      await expect
        .poll(async () => {
          const rect = await bounds(box(page));
          return rect.y + rect.height;
        })
        .toBeLessThanOrEqual(flower.y);
    });
  }

  test('volta à /contato pela navegação do cliente: a caixinha continua funcionando', async ({
    page,
  }) => {
    await page.goto('/about');
    await page.locator('#nav-trigger').click();
    await page.locator('#nav-drawer a[data-nav-href="/contato"]').click();
    await page.waitForURL((url) => url.pathname === '/contato');
    await trigger(page).focus();
    await page.keyboard.press('Enter');
    await expect(box(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(box(page)).toBeHidden();
    await expect(trigger(page)).toBeFocused();
  });
});
