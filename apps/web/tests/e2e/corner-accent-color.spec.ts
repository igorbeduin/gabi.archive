import { expectMusicState, MUSIC_SHOWN, mockMusic } from './fixtures/corner';
import { settlePage } from './fixtures/settle';
import { expect, type Locator, type Page, test } from './fixtures/test';

/**
 * Ícones do canto na cor de destaque do case, sem halo (#771, decisão do dono no walkthrough do
 * beta de 08/12/2026). O voltar, a casinha, o idioma e a música seguem a lógica do nome do trabalho
 * no hover das listas (#720): enquanto um case com cor de destaque (`textColor`) está em hover ou
 * foco em Branding e Trabalhos, eles ficam na cor do título desse case; sem hover, ou num case sem
 * cor, na cor normal do texto da página. Nunca há halo (o `CornerHalo` do #703 saiu), sombra nem a
 * troca clara/escura por luminância da mídia (#757, saiu junto). Na página do case, a cor dele (#896).
 * Em cores forçadas, a cor do sistema.
 *
 * No fixture, só o terceiro case de cada lista tem cor (o mesmo do `directory-text-color.spec.ts`).
 */

const DARK = 'rgb(26, 26, 26)';
const LISTS = [
  { path: '/branding', colored: 2, color: 'rgb(255, 209, 102)' }, // #ffd166, Catarine Camargo
  { path: '/trabalhos', colored: 2, color: 'rgb(154, 209, 212)' }, // #9ad1d4, Djs Gostosas
] as const;

/** Os controles do canto (o idioma e a música pelo link e pelo botão, que pintam o desenho). */
const controls = (page: Page) => ({
  VOLTAR: page.locator('#return-button'),
  CASINHA: page.locator('#home-button'),
  IDIOMA: page.locator('[data-locale-switch] [data-locale-option]'),
  MÚSICA: page.locator('[data-music-toggle]'),
});

/** Os controles e os wrappers deles: nenhum leva filtro ou sombra. */
const DECORATED =
  '.return-button, .home-button, .locale-switch, .locale-switch__link, .music-player, .music-player__toggle';

/** Filtro e sombras de tudo no canto, num mapa por classe; só o que não é `none` aparece. */
function cornerDecorations(page: Page) {
  return page.locator(DECORATED).evaluateAll((elements) =>
    elements.flatMap((el) => {
      const style = getComputedStyle(el);
      return (['filter', 'textShadow', 'boxShadow'] as const)
        .filter((property) => style[property] !== 'none')
        .map((property) => `${el.className} ${property}: ${style[property]}`);
    })
  );
}

/** Nada no canto tem filtro, sombra, nem o SVG dos filtros do halo. */
async function expectNoHalo(page: Page) {
  expect(await cornerDecorations(page)).toEqual([]);
  await expect(page.locator('[id^="corner-halo"]')).toHaveCount(0);
}

/** Cada controle visível pinta o desenho na `color`. */
async function expectControlsColor(page: Page, color: string) {
  for (const [name, locator] of Object.entries(controls(page))) {
    await expect(locator, `${name}: cor`).toHaveCSS('color', color);
  }
}

/** A cor do título do case, como a lista o pinta agora. */
const titleColor = (card: Locator) =>
  card
    .locator('.project-card__title .halo-title__fill')
    .evaluate((el) => getComputedStyle(el).color);

async function openList(page: Page, path: string) {
  await mockMusic(page, 'paused');
  await page.goto(path);
  await settlePage(page);
  await expectMusicState(page, MUSIC_SHOWN);
  const cards = page.locator('.directory .video-hover-trigger');
  await expect(cards.nth(0)).toHaveAttribute('data-hover-bound', 'true');
  return cards;
}

async function openCase(page: Page, path: string) {
  await mockMusic(page, 'paused');
  await page.goto(path);
  await settlePage(page);
  await expectMusicState(page, MUSIC_SHOWN);
}

async function hoverCase(page: Page, cards: Locator, index: number) {
  await cards.nth(index).hover();
  await expect(cards.nth(index)).toHaveClass(/\bis-hovered\b/);
  await expect(page.locator('.directory')).toHaveClass(/\bhas-bg\b/);
}

/** Chega ao case pelo Tab, o caminho real do teclado (o foco fica `:focus-visible`). */
async function tabTo(page: Page, target: Locator) {
  for (let presses = 0; presses < 40; presses += 1) {
    if (await target.evaluate((el) => el === document.activeElement)) {
      return;
    }
    await page.keyboard.press('Tab');
  }
  throw new Error('o Tab não chegou ao case');
}

test.describe('Ícones do canto na cor de destaque do case (#771)', () => {
  test.skip(({ isMobile }) => isMobile, 'hover de mouse, só no desktop');

  for (const { path, colored, color } of LISTS) {
    test(`${path}: no hover do case com cor, os ícones ficam na cor do título, sem halo`, async ({
      page,
    }) => {
      const cards = await openList(page, path);

      // Repouso: a cor normal do texto da página, sem halo.
      await expectControlsColor(page, DARK);
      await expectNoHalo(page);

      // Hover no case com cor: a mesma cor do título dele.
      await hoverCase(page, cards, colored);
      expect(await titleColor(cards.nth(colored))).toBe(color);
      await expectControlsColor(page, color);
      await expectNoHalo(page);

      // Case sem cor: a cor normal, sem halo (o título volta ao escuro também).
      await hoverCase(page, cards, 0);
      expect(await titleColor(cards.nth(0))).toBe(DARK);
      await expectControlsColor(page, DARK);
      await expectNoHalo(page);

      // Fora da lista, quando o fundo some, volta o repouso.
      await hoverCase(page, cards, colored);
      await expectControlsColor(page, color);
      await page.mouse.move(2, 400);
      await expect(page.locator('.directory')).not.toHaveClass(/\bhas-bg\b/);
      await expectControlsColor(page, DARK);
      await expectNoHalo(page);
    });
  }

  test('/trabalhos: com o foco do teclado no case com cor, os ícones usam a cor dele', async ({
    page,
  }) => {
    const cards = await openList(page, '/trabalhos');
    await tabTo(page, cards.nth(2));
    await expectControlsColor(page, 'rgb(154, 209, 212)');
    await expectNoHalo(page);
  });

  test('cores forçadas: no hover do case com cor, os ícones ficam na cor do sistema', async ({
    page,
  }) => {
    await page.emulateMedia({ forcedColors: 'active' });
    const cards = await openList(page, '/branding');
    const rest: Record<string, string> = {};
    for (const [name, locator] of Object.entries(controls(page))) {
      rest[name] = await locator.evaluate((el) => getComputedStyle(el).color);
    }
    await hoverCase(page, cards, 2);
    for (const [name, locator] of Object.entries(controls(page))) {
      const now = await locator.evaluate((el) => getComputedStyle(el).color);
      expect(now, `${name}: cor do sistema, não a do case`).not.toBe('rgb(255, 209, 102)');
      expect(now, `${name}: a mesma do repouso`).toBe(rest[name]);
    }
    await expectNoHalo(page);
  });

  test('da lista ao case com cor pelo Enter, e dele a páginas sem cor, a cor segue a rota (#896)', async ({
    page,
  }) => {
    const cards = await openList(page, '/branding');
    await tabTo(page, cards.nth(2));
    await expectControlsColor(page, 'rgb(255, 209, 102)');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/showcase\/catarine-camargo$/);
    await settlePage(page);
    await expectControlsColor(page, 'rgb(255, 209, 102)');
    await expectNoHalo(page);

    // De um case com cor a outro sem cor, pela navegação do fim do case.
    await page.locator('.showcase-case-nav a[href="/showcase/leticia-piercer"]').click();
    await expect(page).toHaveURL(/\/showcase\/leticia-piercer$/);
    await settlePage(page);
    await expectControlsColor(page, DARK);

    await page.goBack();
    await expect(page).toHaveURL(/\/showcase\/catarine-camargo$/);
    await settlePage(page);
    await expectControlsColor(page, 'rgb(255, 209, 102)');

    // Do case à lista: em repouso, a cor do texto.
    await page.mouse.move(2, 400);
    await page.goBack();
    await expect(page).toHaveURL(/\/branding$/);
    await settlePage(page);
    await expectControlsColor(page, DARK);
  });

  test('cores forçadas: na página do case com cor, a cor do sistema (#896)', async ({ page }) => {
    await page.emulateMedia({ forcedColors: 'active' });
    // A referência é um case sem cor: a mesma cor do sistema nos dois.
    await openCase(page, '/showcase/langart');
    const system: Record<string, string> = {};
    for (const [name, locator] of Object.entries(controls(page))) {
      system[name] = await locator.evaluate((el) => getComputedStyle(el).color);
    }
    await openCase(page, '/showcase/catarine-camargo');
    for (const [name, locator] of Object.entries(controls(page))) {
      await expect(locator, `${name}: cor do sistema`).toHaveCSS('color', system[name]);
    }
  });

  for (const path of ['/', '/about', '/contato', '/archive']) {
    test(`${path}: sem halo nem sombra no canto`, async ({ page }) => {
      await mockMusic(page, 'paused');
      await page.goto(path);
      await settlePage(page);
      await expectMusicState(page, MUSIC_SHOWN);
      await expectNoHalo(page);
    });
  }
});

// Na página do case (#896, decisão do dono de 22/12/2026): a cor da fonte dele, a mesma do hover na
// lista, já no HTML do servidor, em qualquer largura.
test.describe('Ícones do canto na página do case (#896)', () => {
  for (const { path, color } of [
    { path: '/showcase/catarine-camargo', color: 'rgb(255, 209, 102)' },
    { path: '/showcase/djs-gostosas', color: 'rgb(154, 209, 212)' },
    { path: '/en/showcase/djs-gostosas', color: 'rgb(154, 209, 212)' },
    { path: '/showcase/langart', color: DARK },
  ]) {
    test(`${path}: os ícones na cor do case, sem halo`, async ({ page }) => {
      await openCase(page, path);
      await expectControlsColor(page, color);
      await expectNoHalo(page);
    });
  }

  test('a cor do case vem no HTML do servidor', async ({ request }) => {
    const bodyTag = async (path: string) =>
      (await (await request.get(path)).text()).match(/<body[^>]*>/)?.[0] ?? '';
    expect(await bodyTag('/showcase/catarine-camargo')).toContain('--case-accent-color: #ffd166');
    expect(await bodyTag('/showcase/langart')).not.toContain('--case-accent-color');
  });
});
