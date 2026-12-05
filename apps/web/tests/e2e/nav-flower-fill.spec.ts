import { expect, type Page, test } from './fixtures/test';

/**
 * #708 — em todas as páginas a flor do menu é preenchida, sem borda e com a letra preta, na cor do
 * menu da página (a do halo do `NavDrawer`, #628): branca (`#f2f2f2`) no rosa do About, rosa
 * (`#ffc6f7`) nas outras, inclusive no preto do Contato e no quase-preto da 404. Antes, About, 404 e
 * Contato tinham a flor só de contorno (#355, #627), desenhada por um filtro SVG sobre a imagem rosa.
 */

const PINK = { file: /\/images\/flor-menu-(120|240)\.webp$/, rgb: [255, 198, 247] };
const WHITE = { file: /\/images\/flor-menu-branca-(120|240)\.webp$/, rgb: [242, 242, 242] };

const ROUTES = [
  { path: '/', flower: PINK },
  { path: '/archive', flower: PINK },
  { path: '/showcase/leticia-piercer', flower: PINK },
  { path: '/colagens', flower: PINK },
  { path: '/branding', flower: PINK },
  { path: '/trabalhos', flower: PINK },
  { path: '/about', flower: WHITE },
  { path: '/contato', flower: PINK },
  { path: '/rota-que-nao-existe', flower: PINK },
  { path: '/en/about', flower: WHITE },
  { path: '/en/contato', flower: PINK },
];

const LOAD_TIMEOUT = 10_000;

/** O `currentSrc` da flor, só depois de a imagem terminar de carregar (vazio antes). */
function loadedFlowerSrc(page: Page): Promise<string> {
  return page
    .locator('#nav-trigger img.nav-trigger__icon')
    .evaluate((img: HTMLImageElement) => (img.complete ? img.currentSrc : ''));
}

/** A imagem carregada, o filtro do ícone e a cor mais frequente do preenchimento, lida do canvas. */
async function flowerState(page: Page) {
  const icon = page.locator('#nav-trigger img.nav-trigger__icon');
  await expect
    .poll(() => icon.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0), {
      timeout: LOAD_TIMEOUT,
    })
    .toBe(true);
  return icon.evaluate((img: HTMLImageElement) => {
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const context = canvas.getContext('2d');
    context?.drawImage(img, 0, 0);
    const data = context?.getImageData(0, 0, canvas.width, canvas.height).data ?? [];
    const counts = new Map<string, number>();
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] === 255 && data[i] + data[i + 1] + data[i + 2] > 450) {
        const key = `${data[i]},${data[i + 1]},${data[i + 2]}`;
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
    }
    const mode = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
    return {
      src: img.currentSrc,
      filter: getComputedStyle(img).filter,
      fill: mode.split(',').map(Number),
    };
  });
}

function expectFlower(
  state: Awaited<ReturnType<typeof flowerState>>,
  flower: typeof PINK,
  where: string
) {
  expect(state.src, where).toMatch(flower.file);
  // Sem o filtro de contorno (#355/#627): a imagem aparece como é, preenchida.
  expect(state.filter, where).toBe('none');
  expect(state.fill.length, where).toBe(3);
  for (const [i, channel] of state.fill.entries()) {
    expect(
      Math.abs(channel - flower.rgb[i]),
      `${where}: preenchimento ${state.fill}`
    ).toBeLessThanOrEqual(3);
  }
}

test.describe('flor do menu preenchida na cor do menu da página (#708)', () => {
  for (const { path, flower } of ROUTES) {
    test(`em ${path}, a flor é a ${flower === WHITE ? 'branca' : 'rosa'} preenchida`, async ({
      page,
    }) => {
      await page.goto(path);
      expectFlower(await flowerState(page), flower, path);
      await expect(page.locator('svg filter[id^="nav-flower-outline"]')).toHaveCount(0);
    });
  }

  // A primeira troca de cor mostrava a flor da página anterior até a outra chegar: o NavMenu
  // pré-carrega a outra cor depois do `load`, com o navegador ocioso, sem disputar a carga.
  test('em /archive, a flor branca é pré-carregada depois do load', async ({ page }) => {
    await page.goto('/archive');
    await expect
      .poll(
        () =>
          page.evaluate(() =>
            performance
              .getEntriesByType('resource')
              .some((entry) => entry.name.includes('flor-menu-branca-'))
          ),
        { message: 'flor branca pré-carregada', timeout: LOAD_TIMEOUT }
      )
      .toBe(true);
    const timing = await page.evaluate(() => {
      const navigation = performance.getEntriesByType(
        'navigation'
      )[0] as PerformanceNavigationTiming;
      const preload = performance
        .getEntriesByType('resource')
        .find((entry) => entry.name.includes('flor-menu-branca-'));
      return { loadEventEnd: navigation.loadEventEnd, startTime: preload?.startTime ?? -1 };
    });
    expect(timing.loadEventEnd).toBeGreaterThan(0);
    expect(timing.startTime).toBeGreaterThanOrEqual(timing.loadEventEnd);
  });

  // O NavMenu é `transition:persist`: a flor da primeira carga fica, e a cor tem de trocar na rota,
  // também no voltar do navegador.
  test('troca de cor na navegação: About, Contato, Archive, About e voltar ao Archive', async ({
    page,
  }) => {
    await page.goto('/about');
    expectFlower(await flowerState(page), WHITE, '/about');

    const expectLoaded = async (flower: typeof PINK, where: string) => {
      await expect
        .poll(() => loadedFlowerSrc(page), { message: where, timeout: LOAD_TIMEOUT })
        .toMatch(flower.file);
      expectFlower(await flowerState(page), flower, where);
    };

    for (const [href, flower] of [
      ['/contato', PINK],
      ['/archive', PINK],
      ['/about', WHITE],
    ] as const) {
      await page.locator('#nav-trigger').click();
      await page.locator(`.nav-drawer__link[href="${href}"]`).click();
      await expect(page).toHaveURL(new RegExp(`${href}$`));
      await expectLoaded(flower, `${href} (navegação)`);
    }

    await page.goBack();
    await expect(page).toHaveURL(/\/archive$/);
    await expectLoaded(PINK, '/archive (voltar)');
  });
});
