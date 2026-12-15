import { expect, type Page, test } from './fixtures/test';

/**
 * #847 — em Trabalhos Selecionados, em Branding e nos cases dessas listas, o menu da flor aberto
 * pinta cada item na cor da sua seção, como o menu da Home (#702; do `site.json` pela #748, que o
 * `site-colors.spec.ts` confere): o rosa do conjunto sumia sobre os topos escuros dos cases (Djs
 * Gostosas). A letra continua a escura. O item atual fica com a regra dele (halo branco, #628), e
 * as outras páginas continuam com o rosa.
 */

test.use({ contextOptions: { reducedMotion: 'reduce' } });

/** Paleta padrão da #702 (sem cores no `site.json` do fixture). */
const PALETTE: Record<string, string> = {
  '/about': 'rgb(255, 198, 247)',
  '/archive': 'rgb(213, 211, 229)',
  '/colagens': 'rgb(232, 209, 230)',
  '/branding': 'rgb(174, 144, 186)',
  '/trabalhos': 'rgb(149, 183, 183)',
  '/contato': 'rgb(188, 202, 203)',
};
const PINK = PALETTE['/about'];
/** Halo do item atual (`$color-bg-light`, #628). */
const WHITE = 'rgb(242, 242, 242)';
const INK = 'rgb(26, 26, 26)';

/** Abre o menu da flor e devolve, por item, a seção, se é o atual, as cores do halo e da letra. */
async function readOpenDrawer(page: Page) {
  await page.locator('#nav-trigger').click();
  const drawer = page.locator('#nav-drawer');
  await expect.poll(() => drawer.evaluate((el) => getComputedStyle(el).opacity)).toBe('1');
  return page.locator('.nav-drawer__link').evaluateAll((links) =>
    links.map((link) => ({
      href: link.getAttribute('data-nav-href') ?? '',
      current: link.classList.contains('nav-drawer__link--current'),
      floods: [...link.querySelectorAll('[data-halo-flood]')].map(
        (flood) => getComputedStyle(flood).floodColor
      ),
      ink: [...link.querySelectorAll('.halo-title__fill')].map(
        (fill) => getComputedStyle(fill).color
      ),
    }))
  );
}

type DrawerItem = Awaited<ReturnType<typeof readOpenDrawer>>[number];

function expectSectionColors(items: DrawerItem[], currentHref: string) {
  expect(items.map((item) => item.href)).toEqual(Object.keys(PALETTE));
  for (const item of items) {
    expect(item.current, item.href).toBe(item.href === currentHref);
    expect(item.floods.length, item.href).toBeGreaterThan(0);
    for (const flood of item.floods) {
      expect(flood, item.href).toBe(item.current ? WHITE : PALETTE[item.href]);
    }
    for (const ink of item.ink) {
      expect(ink, item.href).toBe(INK);
    }
  }
}

for (const { path, current } of [
  { path: '/trabalhos', current: '/trabalhos' },
  { path: '/branding', current: '/branding' },
  { path: '/showcase/djs-gostosas', current: '/trabalhos' },
  { path: '/showcase/langart', current: '/branding' },
  { path: '/en/trabalhos', current: '/trabalhos' },
  { path: '/en/showcase/langart', current: '/branding' },
]) {
  test(`${path}: cada item do menu da flor na cor da sua seção (#847)`, async ({ page }) => {
    await page.goto(path);
    expectSectionColors(await readOpenDrawer(page), current);
  });
}

for (const path of ['/archive', '/colagens', '/contato']) {
  test(`${path}: o menu da flor continua com o halo rosa (#628, #847)`, async ({ page }) => {
    await page.goto(path);
    const items = await readOpenDrawer(page);
    for (const item of items.filter((entry) => !entry.current)) {
      for (const flood of item.floods) {
        expect(flood, item.href).toBe(PINK);
      }
    }
  });
}

test('a cor acompanha a rota com o menu persistido: do Acervo a um case e de volta (#847)', async ({
  page,
}) => {
  await page.goto('/archive');
  let items = await readOpenDrawer(page);
  expect(items.find((item) => item.href === '/branding')?.floods[0]).toBe(PINK);

  // O drawer é `transition:persist`: a troca de rota não o recria, só troca o `body`.
  await page.locator('.nav-drawer__link[data-nav-href="/trabalhos"]').click();
  await expect(page).toHaveURL(/\/trabalhos$/);
  await expect(page.locator('body')).toHaveAttribute('data-nav-current', '/trabalhos');
  items = await readOpenDrawer(page);
  expectSectionColors(items, '/trabalhos');

  await page.locator('.nav-drawer__link[data-nav-href="/archive"]').click();
  await expect(page).toHaveURL(/\/archive$/);
  items = await readOpenDrawer(page);
  expect(items.find((item) => item.href === '/branding')?.floods[0]).toBe(PINK);
});
