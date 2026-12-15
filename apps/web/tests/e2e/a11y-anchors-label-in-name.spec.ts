import AxeBuilder from '@axe-core/playwright';
import { expectMusicState } from './fixtures/corner';
import { gotoAndSettle } from './fixtures/settle';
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
 * pixel, sem texto visível, e a regra do axe não se aplica a ele. O nome vem do
 * conteúdo, sem `aria-label`: "Música" / "Music", no DOM só para o leitor de
 * tela (`visually-hidden`), fixo nos dois estados; o estado sai só do
 * `aria-pressed` (#559). O globo do idioma também tira o nome do conteúdo, sem
 * `aria-label`, e o nome começa pela sigla visível, o idioma atual (#584): "pt,
 * mudar para English" / "en, switch to Português". Quem usa comando de voz diz
 * "clicar pt". O axe não acusa o globo nem antes da #584 (sem `aria-label` a
 * regra não se aplica), por isso o `expectLocaleName` confere o nome direto.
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
 * Globo do idioma (#584, WCAG 2.5.3): o nome acessível começa pela sigla visível (o idioma atual) e
 * diz o destino, com o `lang` dele. A sigla do destino, que só aparece no hover, fica fora do nome:
 * a sigla não é lida duas vezes.
 */
async function expectLocaleName(page: Page, path: string) {
  const en = path.startsWith('/en');
  const link = page.locator('[data-locale-switch] a[data-locale-option]');
  const visible = (await page.locator('.locale-switch__code-now').innerText()).trim();
  expect(visible).toBe(en ? 'en' : 'pt');
  await expect(link).not.toHaveAttribute('aria-label');
  // O espaço antes da vírgula vem das caixas de bloco (itens do flex, a sigla em grid e o trecho
  // `position: absolute`), não do texto; não afeta fala nem voz.
  await expect(link).toHaveAccessibleName(
    en ? /^en ?, switch to Português$/ : /^pt ?, mudar para English$/
  );
  // Tooltip do destino (#539) só nos portadores `aria-hidden`; no `<a>` o `title` viraria descrição
  // e o destino seria lido de novo.
  await expect(link).not.toHaveAttribute('title');
  await expect(link).toHaveAccessibleDescription('');
  const targetName = en ? 'Português' : 'English';
  for (const tip of [
    link.locator('.locale-switch__tip'),
    link.locator('.locale-switch__code-tip'),
  ]) {
    await expect(tip).toHaveAttribute('aria-hidden', 'true');
    await expect(tip).toHaveAttribute('title', targetName);
  }
  // O que o comando de voz acha pela sigla visível: o próprio globo.
  await expect(page.getByRole('link', { name: new RegExp(`^${visible}\\b`) })).toHaveCount(1);
  await expect(page.locator('.locale-switch__code-next')).toHaveAttribute('aria-hidden', 'true');
  // O nome do destino com a pronúncia dele; o link em si fica no idioma da página.
  await expect(link).not.toHaveAttribute('lang');
  await expect(link.locator('.visually-hidden [lang]')).toHaveAttribute('lang', en ? 'pt' : 'en');
  await expect(link.locator('.locale-switch__code-now')).toHaveAttribute('lang', visible);
}

/** Nome do player só do conteúdo, fixo em qualquer estado (#559): sem `aria-label`. */
async function expectMusicName(page: Page, path: string) {
  const toggle = page.locator('[data-music-toggle]');
  await expect(toggle).not.toHaveAttribute('aria-label');
  await expect(toggle).toHaveAccessibleName(path.startsWith('/en') ? /^Music$/ : /^Música$/);
}

test.describe('Âncoras com href e nome com o texto visível (#548)', () => {
  test.setTimeout(60000);

  for (const route of ROUTES) {
    for (const path of [route, enPath(route)]) {
      test(`${path}: sem <a> sem href e sem label-content-name-mismatch`, async ({ page }) => {
        await showMusicPaused(page);
        await page.goto(path, { waitUntil: 'load' });
        await page.evaluate(() => document.fonts.ready);
        await expectMusicState(page, 'paused');
        await expect(page.locator('[data-music-toggle]')).toBeVisible();

        expect(await anchorsWithoutHref(page)).toEqual([]);
        expect(await labelMismatches(page)).toEqual([]);

        await expectMusicName(page, path);
        await expectLocaleName(page, path);
      });
    }
  }

  for (const path of ['/about', '/en/about']) {
    test(`${path}: música tocando tem o mesmo nome fixo`, async ({ page }) => {
      await showMusicPaused(page);
      await page.goto(path, { waitUntil: 'load' });
      const player = page.locator('[data-music-player]');
      await expectMusicState(page, 'paused');

      await page.locator('[data-music-toggle]').click();
      await expect(player).toHaveAttribute('data-state', /^(playing|waiting)$/);
      await expectMusicName(page, path);
      expect(await labelMismatches(page)).toEqual([]);
    });
  }

  test('item atual do menu é <span aria-current>; o idioma é um link só, para o outro', async ({
    page,
  }) => {
    // O menu é persistido e marca o item atual no `astro:page-load` (`syncCurrentNavItem`): a
    // espera é pelo evento, não pelos 5 s do `expect` depois do `goto` (#785).
    await gotoAndSettle(page, '/about');
    const current = page.locator('#nav-drawer [data-nav-href="/about"]');
    await expect(current).toHaveJSProperty('localName', 'span');
    await expect(current).toHaveAttribute('aria-current', 'page');
    await expect(current).not.toHaveAttribute('tabindex');

    // Globo do #539: só o link para o outro idioma; o atual é a sigla visível dentro dele, que abre
    // o nome (#584).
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

    // Menu aberto: o foco vai ao primeiro link (sem Home desde a #707, e o About é o atual, sem
    // link), e o Tab dá a volta na armadilha.
    await page.locator('#nav-trigger').click();
    await expect(page.locator('#nav-drawer a[data-nav-href="/archive"]')).toBeFocused();
    const visitedNav: string[] = ['/archive'];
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
      new Set(['/archive', '/colagens', '/branding', '/trabalhos', '/contato'])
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

  // Tooltip do destino (#539, #584): o mouse sobre o globo ou sobre a sigla acerta um portador com
  // `title`, que o navegador mostra; o portador é `aria-hidden` e o link segue sem descrição.
  for (const { path, tip } of [
    { path: '/about', tip: 'English' },
    { path: '/en/about', tip: 'Português' },
  ]) {
    test(`${path}: tooltip "${tip}" no globo e na sigla, fora da árvore de acessibilidade`, async ({
      page,
    }) => {
      await page.goto(path);
      const link = page.locator('[data-locale-switch] a[data-locale-option]');
      for (const part of ['.locale-switch__globe', '.locale-switch__code']) {
        // Em poll: a fileira do canto ainda anda na entrada (fonte, "voltar"); o ponto é refeito.
        await expect
          .poll(
            async () => {
              const box = await link.locator(part).boundingBox();
              if (!box) {
                return null;
              }
              const x = box.x + box.width / 2;
              const y = box.y + box.height / 2;
              await page.mouse.move(x, y);
              // O `title` que o navegador mostra é o do elemento com `title` mais perto do ponto.
              return page.evaluate(
                ([px, py]) => {
                  const carrier = document.elementFromPoint(px, py)?.closest('[title]');
                  return carrier
                    ? {
                        title: carrier.getAttribute('title'),
                        hidden: carrier.closest('[aria-hidden="true"]') !== null,
                        inLink: carrier.closest('[data-locale-option]') !== null,
                        isLink: carrier.matches('a'),
                      }
                    : null;
                },
                [x, y]
              );
            },
            { message: part }
          )
          .toEqual({ title: tip, hidden: true, inLink: true, isLink: false });
      }
      await expect(link).toHaveAccessibleDescription('');
    });
  }

  // O globo persiste com a fileira do canto (`transition:persist`); navegar no mesmo idioma não
  // recarrega e o nome segue certo (a troca de idioma recarrega, ADR 014).
  for (const path of ['/about', '/en/about']) {
    test(`${path}: nome do globo com a sigla visível depois de navegar no cliente (#584)`, async ({
      page,
    }) => {
      await page.goto(path);
      await expectLocaleName(page, path);
      await page.locator('#nav-trigger').click();
      await expect(page.locator('#nav-drawer')).toHaveClass(/is-open/);
      await page.locator('#nav-drawer a[data-nav-href="/archive"]').click();
      const archive = path.replace('/about', '/archive');
      await page.waitForURL((url) => url.pathname === archive);
      await expectLocaleName(page, archive);
    });
  }
});
