import { expectMusicState, flowerReserveEnd, mockMusic } from './fixtures/corner';
import { settleRouterNavigation } from './fixtures/settle';
import { expect, type Page, test } from './fixtures/test';

/**
 * Casinha da Home no canto superior direito (#707): o item "Home" saiu do menu da flor e virou um
 * ícone na fileira do canto (voltar, casinha, idioma, música), em todas as páginas fora da Home. O
 * menu aberto diminuiu (`$nav-drawer-scale`), a flor não. Em telas estreitas nada se sobrepõe no
 * canto, nem com o menu aberto. Ordem, vãos e alvos de toque da fileira: `corner-icons.spec.ts`;
 * cor da casinha: `corner-accent-color.spec.ts` (#771) e `chrome-contrast.spec.ts`.
 */

/** Música pausada: o alto-falante aparece e a fileira é a mais larga. */
async function openWithMusic(page: Page, path: string) {
  await mockMusic(page, 'paused');
  await page.goto(path);
  await expectMusicState(page, 'paused');
  await page.evaluate(() => document.fonts.ready);
}

const homeButton = (page: Page) => page.locator('#home-button');

test.describe('Casinha da Home no canto (#707)', () => {
  for (const { path, home, name } of [
    { path: '/about', home: '/', name: 'Página inicial' },
    { path: '/archive', home: '/', name: 'Página inicial' },
    { path: '/en/archive', home: '/en', name: 'Home' },
  ]) {
    test(`${path}: a casinha aparece e leva à Home`, async ({ page }) => {
      await page.goto(path);
      const link = page.getByRole('link', { name, exact: true });
      await expect(link).toHaveId('home-button');
      await expect(link).toBeVisible();
      await expect(link).toHaveAttribute('href', home);

      await settleRouterNavigation(page, () => link.click());
      await expect.poll(() => new URL(page.url()).pathname.replace(/(.)\/$/, '$1')).toBe(home);
      // Persistida, ela some ao chegar na Home pela navegação do ClientRouter.
      await expect(homeButton(page)).toBeHidden();
      await expect(page.getByRole('link', { name, exact: true })).toHaveCount(0);

      // Voltar do navegador: na página interna de novo, a casinha volta a aparecer.
      // A URL muda no `popstate`, antes de a página ser buscada e trocada: a casinha só volta na
      // troca (`astro:after-swap`). Espera o `astro:page-load` da rota e o fim da transição (#785).
      await settleRouterNavigation(page, () => page.goBack());
      await expect.poll(() => new URL(page.url()).pathname).toBe(path);
      await expect(page.locator('body')).toHaveAttribute('data-path', path);
      await expect(homeButton(page)).toBeVisible();
      await expect(page.getByRole('link', { name, exact: true })).toHaveId('home-button');
    });
  }

  for (const { path, name } of [
    { path: '/', name: 'Página inicial' },
    { path: '/en', name: 'Home' },
  ]) {
    test(`${path}: na Home não há casinha`, async ({ page }) => {
      await page.goto(path);
      await expect(homeButton(page)).toBeHidden();
      await expect(homeButton(page)).toHaveCSS('visibility', 'hidden');
      await expect(page.getByRole('link', { name, exact: true })).toHaveCount(0);
    });
  }

  for (const path of ['/about', '/en/archive']) {
    test(`${path}: o menu da flor não tem Home`, async ({ page }) => {
      await page.goto(path);
      await page.locator('#nav-trigger').click();
      await expect(page.locator('#nav-drawer')).toHaveClass(/is-open/);
      const hrefs = await page
        .locator('.nav-drawer__link')
        .evaluateAll((els) => els.map((el) => el.getAttribute('data-nav-href')));
      expect(hrefs).toEqual([
        '/about',
        '/archive',
        '/colagens',
        '/branding',
        '/trabalhos',
        '/contato',
      ]);
      await expect(page.locator('#nav-drawer')).not.toContainText(/home/i);
    });
  }
});

/**
 * Desenho da casinha (#772): a grade 13 × 13 da issue, sem a porta e sem a linha de baixo do
 * telhado (o beiral), com as pontas do telhado vazando 1 pixel para os lados. `#` é o traço, em
 * `currentColor`; `o` é o miolo, vazado desde a #771; `.` é vazio. O teste lê o `d` do SVG servido
 * e pinta cada retângulo numa grade, então qualquer pixel a mais ou a menos reprova.
 */
const HOUSE_GRID = [
  '......#......',
  '.....#o#.....',
  '....#ooo#....',
  '...#ooooo#...',
  '..#ooooooo#..',
  '.#ooooooooo#.',
  '#.#ooooooo#.#',
  '..#ooooooo#..',
  '..#ooooooo#..',
  '..#ooooooo#..',
  '..#ooooooo#..',
  '..#ooooooo#..',
  '..#########..',
];

/** Um retângulo no formato dos ícones pixel do canto: `M x y h w v a h -w z`. */
const RECT = /^M(\d+) (\d+)h(\d+)v(\d+)h-(\d+)z$/;

/**
 * Pinta numa grade 13 × 13 os retângulos do `d`. Recusa o subcaminho fora do formato, o que não
 * fecha e o pixel pintado duas vezes, então a grade é exatamente o que o navegador desenha.
 */
function rasterizePath(d: string): string[] {
  const grid = Array.from({ length: 13 }, () => Array<string>(13).fill('.'));
  for (const sub of d.trim().split(/(?=M)/)) {
    const match = RECT.exec(sub);
    expect(match, `subcaminho fora do formato: "${sub}"`).not.toBeNull();
    const [x, y, w, h, back] = (match as RegExpExecArray).slice(1).map(Number);
    expect(back, `subcaminho "${sub}" fecha no começo`).toBe(w);
    for (let row = y; row < y + h; row++) {
      for (let col = x; col < x + w; col++) {
        expect(grid[row]?.[col], `pixel ${col},${row} fora da grade ou repetido`).toBe('.');
        grid[row][col] = '#';
      }
    }
  }
  return grid.map((row) => row.join(''));
}

test.describe('Desenho da casinha (#772)', () => {
  test('o SVG é a grade 13 × 13 da issue: sem porta e sem o beiral', async ({ page }) => {
    await page.goto('/about');
    const svg = homeButton(page).locator('svg');
    await expect(svg).toHaveAttribute('viewBox', '0 0 13 13');
    await expect(svg).toHaveAttribute('width', '26');
    await expect(svg).toHaveAttribute('height', '26');
    await expect(svg).toHaveAttribute('shape-rendering', 'crispEdges');

    // Um caminho só, o traço: o miolo é vazado (#771), então `o` e `.` ficam vazios.
    const paths = svg.locator('path');
    await expect(paths).toHaveCount(1);
    await expect(paths).toHaveAttribute('fill', 'currentColor');
    const d = (await paths.getAttribute('d')) ?? '';

    const expected = HOUSE_GRID.map((row) => row.replace(/o/g, '.'));
    expect(rasterizePath(d)).toEqual(expected);
  });
});

/** Caixas que não podem se cruzar: os quatro controles do canto e, com o menu aberto, os itens. */
async function cornerLayout(page: Page) {
  const reserve = await flowerReserveEnd(page);
  const layout = await page.evaluate(() => {
    const rect = (el: Element | null) => {
      const r = el?.getBoundingClientRect();
      return r ? { left: r.left, top: r.top, right: r.right, bottom: r.bottom } : null;
    };
    return {
      iconWidth: document.querySelector<HTMLElement>('.nav-trigger__icon')?.offsetWidth ?? 0,
      controls: Object.fromEntries(
        [
          ['voltar', '#return-button'],
          ['casinha', '#home-button'],
          ['idioma', '[data-locale-switch] a[data-locale-option]'],
          ['música', '[data-music-toggle]'],
        ].map(([name, selector]) => [name, rect(document.querySelector(selector))])
      ),
      items: [...document.querySelectorAll('.nav-drawer__link')].map((el) => ({
        href: el.getAttribute('data-nav-href'),
        ...rect(el),
      })),
    };
  });
  return { reserve, ...layout };
}

type Box = { left: number; top: number; right: number; bottom: number };
type Layout = Awaited<ReturnType<typeof cornerLayout>>;
const overlaps = (a: Box, b: Box) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/** Controles fora da área da flor, dentro da tela, na ordem e sem se cruzar. */
function expectRowClear(layout: Layout, width: number) {
  const controls = Object.entries(layout.controls) as [string, Box | null][];
  for (const [name, box] of controls) {
    expect(box, name).not.toBeNull();
    expect(box?.left ?? 0, `${name} fora da área da flor`).toBeGreaterThanOrEqual(layout.reserve);
    expect(box?.right ?? Number.POSITIVE_INFINITY, `${name} dentro da tela`).toBeLessThanOrEqual(
      width
    );
  }
  for (let i = 0; i < controls.length - 1; i++) {
    const [nameA, a] = controls[i];
    const [nameB, b] = controls[i + 1];
    expect((a as Box).right, `${nameA} antes de ${nameB}`).toBeLessThan((b as Box).left);
  }
}

/** Nenhum item do menu aberto cruza um controle do canto ou sai da tela. */
function expectDrawerClear(layout: Layout, width: number, height: number) {
  expect(layout.items).toHaveLength(6);
  for (const item of layout.items) {
    for (const [name, box] of Object.entries(layout.controls)) {
      expect(overlaps(item as Box, box as Box), `${item.href} × ${name}`).toBe(false);
    }
    expect(item.right, `${item.href} dentro da tela`).toBeLessThanOrEqual(width);
    expect(item.bottom, `${item.href} dentro da tela`).toBeLessThanOrEqual(height);
  }
}

/** Tamanho da flor por largura: 80 px no celular (<= 768 px, #891) e 120 px no desktop (#707). */
const flowerWidth = (layout: Layout) => layout.iconWidth;

for (const { width, height, touch } of [
  { width: 320, height: 640, touch: true },
  { width: 360, height: 800, touch: true },
  { width: 390, height: 844, touch: true },
  { width: 1440, height: 900, touch: false },
]) {
  test.describe(`Canto sem sobreposição, ${width} × ${height} (#707)`, () => {
    test.use({ viewport: { width, height }, hasTouch: touch });

    test('fileira fora da área da flor, sem controles cruzados, também com o menu aberto', async ({
      page,
      isMobile,
    }) => {
      test.skip(isMobile, 'a largura é a do teste');
      await openWithMusic(page, '/archive');

      const expectedFlower = width <= 768 ? 80 : 120;
      const closed = await cornerLayout(page);
      expectRowClear(closed, width);
      expect(flowerWidth(closed)).toBeCloseTo(expectedFlower, 0);

      await page.locator('#nav-trigger').click();
      await expect
        .poll(() => page.locator('#nav-drawer').evaluate((el) => getComputedStyle(el).opacity))
        .toBe('1');
      const open = await cornerLayout(page);
      expect(flowerWidth(open)).toBeCloseTo(expectedFlower, 0);
      expectDrawerClear(open, width, height);
    });
  });
}
