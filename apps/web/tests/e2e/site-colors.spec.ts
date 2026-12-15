import { flowerImage, flowerShare } from './fixtures/flower';
import { CUSTOM_SITE_COLORS, SITE_COLORS_PATH } from './fixtures/site-colors.mjs';
import { expect, type Page, test } from './fixtures/test';

/**
 * #748 — as cores do menu da Home e das bandejas do /colagens vêm do `site.json` (campo `colors`,
 * editado no `/admin/site`), em tempo de execução: o servidor do fixture passa a servir o documento
 * com cores (`site-colors.mjs`) no mesmo build, sem deploy, e cada ponto que usava a cor do item
 * passa a usar a nova. Sem as cores, a paleta da #702 (o `home-nav-palette.spec.ts` confere).
 *
 * A troca vale para o servidor inteiro: esta spec é o projeto `site-colors` do
 * `playwright.config.ts`, em série e antes dos outros, e volta ao fixture no fim de cada teste.
 */

test.describe.configure({ mode: 'default' });

const CATALOG = 'http://localhost:4399';

async function setSiteColors(on: boolean): Promise<void> {
  const res = await fetch(`${CATALOG}${SITE_COLORS_PATH}${on ? '?on=1' : ''}`);
  expect(res.status, 'troca das cores do fixture').toBe(204);
}

test.beforeEach(async () => {
  await setSiteColors(true);
});

test.afterEach(async () => {
  await setSiteColors(false);
});

const rgb = (hex: string) =>
  `rgb(${[1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)).join(', ')})`;

const ABOUT = rgb(CUSTOM_SITE_COLORS.about);
const TRAY = rgb(CUSTOM_SITE_COLORS.colagensTray);

/** O valor de uma variável CSS resolvido numa cor real (o `--x` sozinho volta como texto). */
function resolvedColor(page: Page, selector: string, variable: string) {
  return page
    .locator(selector)
    .first()
    .evaluate((el, name) => {
      const probe = document.createElement('span');
      probe.style.color = getComputedStyle(el).getPropertyValue(name).trim();
      el.appendChild(probe);
      const color = getComputedStyle(probe).color;
      probe.remove();
      return color;
    }, variable);
}

/** Uma propriedade computada de um elemento (inclusive escondido ou de SVG). */
function computed(page: Page, selector: string, property: string) {
  return page
    .locator(selector)
    .first()
    .evaluate((el, name) => getComputedStyle(el).getPropertyValue(name), property);
}

test.describe('cores do site.json em tempo de execução (#748)', () => {
  test('o <html> leva só as cores do documento, como variáveis CSS', async ({ page }) => {
    await page.goto('/');
    const style = await page.locator('html').getAttribute('style');
    expect(style).toBe(
      '--nav-about:#a8d8ea;--nav-archive:#f5e6a8;--nav-colagens:#c8f0c0;--nav-branding:#f0b8a0;' +
        '--nav-trabalhos:#b0c4f0;--nav-contato:#e0e0a0;--colagens-tray:#4a7fd0'
    );
    await setSiteColors(false);
    await page.goto('/');
    expect(await page.locator('html').getAttribute('style')).toBeNull();
  });

  test('Home: o halo de cada rótulo do menu na cor do documento, letra escura', async ({
    page,
  }) => {
    await page.goto('/');
    const items = await page.locator('.collage__nav .collage__nav-link').evaluateAll((links) =>
      links.map((link) => ({
        href: link.getAttribute('href') ?? '',
        floods: [...link.querySelectorAll('[data-halo-flood]')].map(
          (flood) => getComputedStyle(flood).floodColor
        ),
        ink: [...link.querySelectorAll('.halo-title__fill')].map(
          (fill) => getComputedStyle(fill).color
        ),
      }))
    );
    const expected: Record<string, string> = {
      '/about': CUSTOM_SITE_COLORS.about,
      '/archive': CUSTOM_SITE_COLORS.archive,
      '/colagens': CUSTOM_SITE_COLORS.colagens,
      '/branding': CUSTOM_SITE_COLORS.branding,
      '/trabalhos': CUSTOM_SITE_COLORS.trabalhos,
      '/contato': CUSTOM_SITE_COLORS.contato,
    };
    expect(items.map((item) => item.href)).toEqual(Object.keys(expected));
    for (const item of items) {
      expect(item.floods.length, item.href).toBeGreaterThan(0);
      for (const flood of item.floods) {
        expect(flood, item.href).toBe(rgb(expected[item.href]));
      }
      for (const ink of item.ink) {
        expect(ink, item.href).toBe('rgb(26, 26, 26)');
      }
    }
    // Brilhinhos (#701): a cor que a camada passa ao canvas.
    expect(await resolvedColor(page, '#pixel-trail-layer', '--pixel-trail-color')).toBe(ABOUT);
  });

  test('About: o fundo da página e a flor branca', async ({ page }) => {
    await page.goto('/about');
    await expect(page.locator('body')).toHaveCSS('background-color', ABOUT);
    // No fundo do About a flor continua branca (#708).
    expect((await flowerImage(page)).filter).toBe('url("#nav-flower-tint-white")');
    expect(await flowerShare(page, '#f2f2f2')).toBeGreaterThan(0.25);
  });

  test('menu da flor: a flor e o halo dos rótulos na cor do About', async ({ page }) => {
    await page.goto('/archive');
    expect((await flowerImage(page)).filter).toBe('url("#nav-flower-tint-pink")');
    expect(await flowerShare(page, CUSTOM_SITE_COLORS.about)).toBeGreaterThan(0.25);
    expect(await flowerShare(page, '#ffc6f7')).toBe(0);
    await page.locator('#nav-trigger').click();
    const drawerFlood = page
      .locator('.nav-drawer__link:not(.nav-drawer__link--current) [data-halo-flood]')
      .first();
    await expect
      .poll(() => drawerFlood.evaluate((el) => getComputedStyle(el).floodColor))
      .toBe(ABOUT);
    // A etiqueta e o "x" do Acervo (o rosa do conjunto).
    expect(await computed(page, '.archive-item__tooltip', 'background-color')).toBe(ABOUT);
    expect(await computed(page, '.archive-lightbox__close', 'background-color')).toBe(ABOUT);
    expect(await computed(page, '.archive-lightbox__caption', 'background-color')).toBe(ABOUT);
    // A barra do Lightbox deriva os tons da cor do About (`oklch(from <cor> …)`): o bisel escuro
    // resolvido (um `color` de prova, convertido a sRGB num canvas) sai do azul do teste, não do
    // `#b04f97` do rosa padrão.
    const dark = await page.locator('.archive-lightbox__images').evaluate((el) => {
      const probe = document.createElement('span');
      probe.style.color = getComputedStyle(el).getPropertyValue('--sb-dark').trim();
      el.appendChild(probe);
      const canvas = document.createElement('canvas');
      canvas.width = 1;
      canvas.height = 1;
      const context = canvas.getContext('2d', { willReadFrequently: true });
      if (!context) {
        return [];
      }
      context.fillStyle = getComputedStyle(probe).color;
      probe.remove();
      context.fillRect(0, 0, 1, 1);
      return [...context.getImageData(0, 0, 1, 1).data].slice(0, 3);
    });
    // `oklch(from #a8d8ea calc(l - 0.318) calc(c * 1.7) calc(h + 7))`, medido no Chromium.
    [34, 119, 154].forEach((channel, c) => {
      expect(Math.abs((dark[c] ?? -99) - channel), `bisel ${dark}`).toBeLessThanOrEqual(4);
    });
  });

  test('menu da flor em Branding: cada item na cor do documento (#847)', async ({ page }) => {
    await page.goto('/branding');
    await page.locator('#nav-trigger').click();
    const drawer = page.locator('#nav-drawer');
    await expect.poll(() => drawer.evaluate((el) => getComputedStyle(el).opacity)).toBe('1');
    for (const key of ['about', 'archive', 'colagens', 'trabalhos', 'contato'] as const) {
      const floods = await page
        .locator(`.nav-drawer__link[data-nav-href="/${key}"] [data-halo-flood]`)
        .evaluateAll((els) => els.map((el) => getComputedStyle(el).floodColor));
      expect(floods.length, key).toBeGreaterThan(0);
      for (const flood of floods) {
        expect(flood, key).toBe(rgb(CUSTOM_SITE_COLORS[key]));
      }
    }
  });

  test('/colagens: as bandejas e a dica dos gestos na cor da bandeja', async ({ page }) => {
    await page.goto('/colagens');
    const trays = page.locator('[data-colagens-tray]');
    await expect(trays).toHaveCount(2);
    for (const tray of await trays.all()) {
      await expect(tray).toHaveCSS('border-top-color', TRAY);
    }
    await expect(page.locator('.colagens__tray-bar').first()).toHaveCSS(
      'border-bottom-color',
      TRAY
    );
    expect(await computed(page, '[data-colagens-gesture-tip]', 'border-top-color')).toBe(TRAY);
  });

  test('/contato: as letras e a caixinha do e-mail na cor do About', async ({ page }) => {
    await page.goto('/contato');
    await expect(page.locator('.contato-card')).toHaveCSS('color', ABOUT);
    expect(await computed(page, '.contato-card__email-box', 'background-color')).toBe(ABOUT);
    expect((await flowerImage(page)).filter).toBe('url("#nav-flower-tint-pink")');
    expect(await flowerShare(page, CUSTOM_SITE_COLORS.about)).toBeGreaterThan(0.25);
    // O canto segue o rosa trocado no admin, como os links (#800).
    for (const selector of [
      '#home-button',
      '[data-locale-switch] [data-locale-option]',
      '[data-music-toggle]',
    ]) {
      await expect(page.locator(selector), selector).toHaveCSS('color', ABOUT);
    }
  });

  test('a bandeja sem cor no documento segue a cor do About', async ({ page }) => {
    await page.goto('/colagens');
    // Sem `--colagens-tray` no `<html>`, o padrão do `:root` aponta para `--nav-about`.
    await page.evaluate(() => document.documentElement.style.removeProperty('--colagens-tray'));
    await expect(page.locator('[data-colagens-tray]').first()).toHaveCSS('border-top-color', ABOUT);
  });
});
