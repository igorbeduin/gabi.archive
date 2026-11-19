import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from './fixtures/test';

/**
 * Guarda da classe inteira da #548, em PT e em EN, nas rotas principais:
 *
 * 1. nenhum `<a>` sem `href` (auditoria `crawlable-anchors` do Lighthouse): o
 *    item atual do menu e o idioma atual viram `<span aria-current>`;
 * 2. nenhum controle cujo nome acessível não contém o texto visível (regra
 *    `label-content-name-mismatch` do axe, WCAG 2.5.3). A regra é experimental
 *    no axe e fica fora do `a11y.spec.ts`; aqui ela roda sozinha.
 *
 * O player de música só aparece com playlist: a spec responde o manifesto e o
 * áudio, com a preferência "pausado". Desde o #539 o botão é um alto-falante
 * pixel: "música off" fica no DOM só para o leitor de tela (`visually-hidden`),
 * a regra do axe não se aplica a ele (não há texto visível), e o nome continua
 * começando por esse texto ("Música off, tocar música"). O globo do idioma
 * tira o nome do conteúdo ("English"), sem `aria-label`; as siglas visíveis são
 * `aria-hidden`.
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

const enPath = (route: string) => (route === '/' ? '/en' : `/en${route}`);

const MANIFEST = {
  version: 1,
  catalog: 'music',
  mode: 'loop',
  order: ['lullaby'],
  items: {
    lullaby: { id: 'lullaby', key: 'music/lullaby.mp3', title: 'Happy Lullaby', ext: 'mp3' },
  },
};

async function showMusicPaused(page: Page) {
  await page.route('**/catalogs/music.manifest.json', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'Access-Control-Allow-Origin': '*' },
      body: JSON.stringify(MANIFEST),
    })
  );
  await page.addInitScript(() => {
    try {
      localStorage.setItem('gabi-music', 'paused');
    } catch {
      // sem storage o player toca ou espera o gesto; a checagem segue valendo
    }
  });
}

/** `<a>` sem `href` na página, com o HTML de abertura de cada um para a mensagem. */
function anchorsWithoutHref(page: Page): Promise<string[]> {
  return page
    .locator('a:not([href])')
    .evaluateAll((els) => els.map((el) => el.outerHTML.slice(0, 160)));
}

async function labelMismatches(page: Page) {
  const results = await new AxeBuilder({ page })
    .withRules(['label-content-name-mismatch'])
    .analyze();
  return results.violations.flatMap((v) => v.nodes.map((n) => n.html));
}

/**
 * O nome acessível começa pelo texto do controle (sem o que é `aria-hidden`; o que é só para o
 * leitor de tela conta), sem ligar para a caixa.
 */
async function nameStartsWithVisibleText(page: Page, selector: string) {
  const control = page.locator(selector);
  const visible = await control.evaluate((el) => {
    const clone = el.cloneNode(true) as HTMLElement;
    for (const hidden of clone.querySelectorAll('[aria-hidden="true"]')) {
      hidden.remove();
    }
    return (clone.textContent ?? '').replace(/\s+/g, ' ').trim().toLocaleLowerCase();
  });
  const name = ((await control.getAttribute('aria-label')) ?? '').toLocaleLowerCase();
  expect(visible.length, selector).toBeGreaterThan(0);
  expect(name.startsWith(visible), `${selector}: "${name}" não começa com "${visible}"`).toBe(true);
}

test.describe('Âncoras com href e nome com o texto visível (#548)', () => {
  test.setTimeout(60000);

  for (const route of ROUTES) {
    for (const path of [route, enPath(route)]) {
      test(`${path}: sem <a> sem href e sem label-content-name-mismatch`, async ({ page }) => {
        await showMusicPaused(page);
        await page.goto(path, { waitUntil: 'load' });
        await page.evaluate(() => document.fonts.ready);
        await expect(page.locator('[data-music-player]')).toHaveAttribute('data-state', 'paused');
        await expect(page.locator('[data-music-toggle]')).toBeVisible();

        expect(await anchorsWithoutHref(page)).toEqual([]);
        expect(await labelMismatches(page)).toEqual([]);

        await nameStartsWithVisibleText(page, '[data-music-toggle]');
        await nameStartsWithVisibleText(page, '[data-contact-toggle]');
      });
    }
  }

  for (const path of ['/about', '/en/about']) {
    test(`${path}: música tocando também começa pelo texto visível`, async ({ page }) => {
      await showMusicPaused(page);
      await page.goto(path, { waitUntil: 'load' });
      const player = page.locator('[data-music-player]');
      await expect(player).toHaveAttribute('data-state', 'paused');

      await page.locator('[data-music-toggle]').click();
      await expect(player).toHaveAttribute('data-state', /^(playing|waiting)$/);
      await nameStartsWithVisibleText(page, '[data-music-toggle]');
      expect(await labelMismatches(page)).toEqual([]);
    });
  }

  test('item atual do menu é <span aria-current>; o idioma é um link só, para o outro', async ({
    page,
  }) => {
    await page.goto('/about');
    const current = page.locator('#nav-drawer [data-nav-href="/about"]');
    await expect(current).toHaveJSProperty('localName', 'span');
    await expect(current).toHaveAttribute('aria-current', 'page');
    await expect(current).not.toHaveAttribute('tabindex');

    // Globo do #539: só o link para o outro idioma; o atual é a sigla `aria-hidden` dentro dele.
    await expect(page.locator('[data-locale-switch] [data-locale-option="pt"]')).toHaveCount(0);
    await expect(page.locator('[data-locale-switch] [data-locale-option="en"]')).toHaveAttribute(
      'href',
      '/en/about'
    );
  });

  test('Tab no menu aberto e no seletor de idioma nunca para no item atual', async ({ page }) => {
    await page.goto('/about');

    // Seletor de idioma, menu fechado (inerte): Tab desde o topo até o link "EN".
    const visitedLocale: string[] = [];
    for (let i = 0; i < 60; i += 1) {
      await page.keyboard.press('Tab');
      const option = await page.evaluate(
        () => (document.activeElement as HTMLElement | null)?.dataset.localeOption ?? ''
      );
      if (option) {
        visitedLocale.push(option);
      }
      if (option === 'en') {
        break;
      }
    }
    expect(visitedLocale).toEqual(['en']);

    // Menu aberto: o foco vai ao primeiro item, e o Tab dá a volta na armadilha.
    await page.locator('#nav-trigger').click();
    await expect(page.locator('#nav-drawer a[data-nav-href="/"]')).toBeFocused();
    const visitedNav: string[] = ['/'];
    for (let i = 0; i < 8; i += 1) {
      await page.keyboard.press('Tab');
      visitedNav.push(
        await page.evaluate(
          () => (document.activeElement as HTMLElement | null)?.dataset.navHref ?? ''
        )
      );
    }
    expect(visitedNav).not.toContain('/about');
    expect(new Set(visitedNav)).toEqual(
      new Set(['/', '/archive', '/colagens', '/branding', '/trabalhos', '/contato'])
    );
  });

  test('menu persistido troca a tag do item atual na navegação do cliente', async ({ page }) => {
    await page.goto('/en/about');
    await page.locator('#nav-trigger').click();
    await expect(page.locator('#nav-drawer')).toHaveClass(/is-open/);
    await page.locator('#nav-drawer a[data-nav-href="/archive"]').click();
    await page.waitForURL((url) => url.pathname === '/en/archive');

    const archive = page.locator('#nav-drawer [data-nav-href="/archive"]');
    await expect(archive).toHaveJSProperty('localName', 'span');
    await expect(archive).toHaveAttribute('aria-current', 'page');
    await expect(page.locator('#nav-drawer [data-nav-href="/about"]')).toHaveAttribute(
      'href',
      '/en/about'
    );
    expect(await anchorsWithoutHref(page)).toEqual([]);
  });
});
