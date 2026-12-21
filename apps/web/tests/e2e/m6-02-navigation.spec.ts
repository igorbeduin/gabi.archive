import type { Page } from '@playwright/test';
import { armPageLoad, openHomeMenu } from './fixtures/settle';
import { expect, test } from './fixtures/test';

/**
 * Halo do menu da flor pela cor da página (#628, substitui a regra de cor da #30 e da #387):
 * rosa (`$color-bg-pink`) nos fundos claro e preto, o branco do site (`$color-bg-light`) no
 * rosa do About. O item atual tem a outra cor e fica 120% maior; no Contato (`black`), halo
 * preto e letra rosa. A 404 (`dark`) não tem item atual.
 */
const PINK = { hex: '#ffc6f7', rgb: 'rgb(255, 198, 247)' };
const SITE_WHITE = { hex: '#f2f2f2', rgb: 'rgb(242, 242, 242)' };
const BLACK = { hex: '#000000', rgb: 'rgb(0, 0, 0)' };
/** Tinta dos rótulos (`$color-text-dark`). */
const INK_DARK = 'rgb(26, 26, 26)';
/** `scale($nav-drawer-current-scale)` resolvido. */
const CURRENT_TRANSFORM = 'matrix(1.2, 0, 0, 1.2, 0, 0)';
const HOVER_TRANSFORM = 'matrix(1.05, 0, 0, 1.05, 0, 0)';

/** `#fff` → `#ffffff`, lower-case: o minificador pode encurtar o hex. */
function hex(value: string): string {
  const v = value.trim().toLowerCase();
  return /^#[0-9a-f]{3}$/.test(v) ? `#${[...v.slice(1)].map((c) => c + c).join('')}` : v;
}

type PageBg = 'light' | 'pink' | 'black' | 'dark';

interface LabelColors {
  halo: { hex: string; rgb: string };
  ink: string;
}

/** Cores esperadas no fundo `bg`: dos itens comuns e do item atual. */
const DRAWER_COLORS: Record<PageBg, { other: LabelColors; current: LabelColors }> = {
  light: {
    other: { halo: PINK, ink: INK_DARK },
    current: { halo: SITE_WHITE, ink: INK_DARK },
  },
  pink: {
    other: { halo: SITE_WHITE, ink: INK_DARK },
    current: { halo: PINK, ink: INK_DARK },
  },
  black: {
    other: { halo: PINK, ink: INK_DARK },
    current: { halo: BLACK, ink: PINK.rgb },
  },
  // Sem item atual na 404.
  dark: {
    other: { halo: PINK, ink: INK_DARK },
    current: { halo: PINK, ink: INK_DARK },
  },
};

/**
 * Em Trabalhos, Branding e nos cases deles, cada item que não é o atual tem a cor da sua seção, a
 * paleta da #702 do menu da Home (#847); o atual continua com a regra do fundo.
 */
const SECTION_COLORS: Record<string, LabelColors['halo']> = {
  '/about': PINK,
  '/archive': { hex: '#d5d3e5', rgb: 'rgb(213, 211, 229)' },
  '/colagens': { hex: '#e8d1e6', rgb: 'rgb(232, 209, 230)' },
  '/branding': { hex: '#ae90ba', rgb: 'rgb(174, 144, 186)' },
  '/trabalhos': { hex: '#95b7b7', rgb: 'rgb(149, 183, 183)' },
  '/contato': { hex: '#bccacb', rgb: 'rgb(188, 202, 203)' },
};

async function openDrawer(page: Page) {
  await page.locator('#nav-trigger').click();
  const drawer = page.locator('#nav-drawer');
  await expect(drawer).toHaveClass(/is-open/);
  // A abertura é um tween do GSAP: opacidade 1 = tween terminado.
  await expect(drawer).toHaveCSS('opacity', '1');
}

/**
 * Clica no item `href` do menu aberto e espera a rota nova assentar. O `astro:page-load` da rota
 * nova fecha o menu depois da troca de URL: sem esperar por ele (e pelo fim do fechamento), uma
 * reabertura logo depois é atropelada pelo fechamento.
 */
async function navigateViaDrawer(page: Page, href: string) {
  const pageLoad = await armPageLoad(page);
  await page.locator(`.nav-drawer__link[data-nav-href="${href}"]`).click();
  await expect(page).toHaveURL(new RegExp(`${href}$`));
  await pageLoad();
  await expect(page.locator('#nav-drawer')).toHaveCSS('opacity', '0');
}

test.describe('Nav Drawer label overlap', () => {
  /**
   * A falha mais visível da auditoria visual: "Selecionados" usava
   * `transform: translateX(-25px)`, que desloca visualmente sem alterar a
   * caixa reservada pelo flex, invadindo os rótulos vizinhos. O teste
   * verifica a ausência de sobreposição horizontal entre os itens do menu.
   */
  test('menu labels should not overlap horizontally when open', async ({ page }) => {
    await page.goto('/about');
    await page.locator('#nav-trigger').click();
    await expect(page.locator('#nav-drawer')).toHaveClass(/is-open/);

    const items = page.locator('.nav-drawer__item');
    const boxes = await items.evaluateAll((els) =>
      els.map((el) => el.getBoundingClientRect().toJSON())
    );

    expect(boxes).toHaveLength(6);

    for (let i = 0; i < boxes.length - 1; i++) {
      // Em linha (tela larga) o próximo item começa depois que o atual termina;
      // em coluna (#294, #308), abaixo dele.
      const apart = boxes[i + 1].left >= boxes[i].right || boxes[i + 1].top >= boxes[i].bottom;
      expect(apart, `item ${i + 1} sobrepõe o item ${i}`).toBe(true);
    }
  });

  test('trabalhos selecionados stack matches home (z-index, left offset, gap)', async ({
    page,
    isMobile,
  }) => {
    await page.goto('/archive');
    await page.locator('#nav-trigger').click();
    await expect(page.locator('#nav-drawer')).toHaveClass(/is-open/);

    const link = page.locator('.nav-drawer__link[data-nav-href="/trabalhos"]');
    const top = link.locator('.halo-title').first();
    const bottom = link.locator('.halo-title').nth(1);

    const metrics = await Promise.all([
      top.evaluate((el) => {
        const s = getComputedStyle(el);
        const z = (sel: string) => {
          const node = el.querySelector(sel);
          return node ? Number(getComputedStyle(node).zIndex) : Number.NaN;
        };
        return {
          zIndex: s.zIndex,
          haloZ: z('.halo-title__halo'),
          fillZ: z('.halo-title__fill'),
          halo: s.getPropertyValue('--halo-color').trim(),
        };
      }),
      bottom.evaluate((el) => {
        const s = getComputedStyle(el);
        return {
          zIndex: Number(s.zIndex),
          marginTop: parseFloat(s.marginTop),
          transform: s.transform,
        };
      }),
    ]);

    const [topMetrics, bottomMetrics] = metrics;

    // Camadas como na Home (#264): Trabalhos não forma stacking context, e
    // Selecionados (2ª linha) fica entre o halo e a tinta de Trabalhos.
    // A prova por pixel está em `stacked-nav-label.spec.ts`.
    expect(topMetrics.zIndex).toBe('auto');
    expect(bottomMetrics.zIndex).toBeGreaterThan(topMetrics.haloZ);
    expect(topMetrics.fillZ).toBeGreaterThan(bottomMetrics.zIndex);
    if (isMobile) {
      // No celular (#889, opção C), o item empilhado fica alinhado à esquerda sem o
      // deslocamento fixo de −18,75 px da Home.
      expect(bottomMetrics.marginTop).toBeLessThan(0);
      expect(bottomMetrics.marginTop).toBeGreaterThan(-10);
      expect(bottomMetrics.transform).toBe('none');
    } else {
      // Mesmo leading da Home no desktop: (0.875 − 1) × 150px = −18,75px (#510).
      expect(bottomMetrics.marginTop).toBeCloseTo(-18.75, 1);
      // Home: translateX(−1 × size token) — matrix e* deve ser negativo.
      expect(bottomMetrics.transform).toMatch(/matrix\(/);
      const tx = Number(bottomMetrics.transform.split(',')[4]);
      expect(tx).toBeLessThan(0);
    }
    // Item inativo no fundo claro: halo rosa (não o verde da Home, #628).
    expect(hex(topMetrics.halo)).toBe(PINK.hex);
  });

  /** Mesmo defeito, mesma construção, repetido no rodapé da Home (item 6.1 da M6-02). */
  test('home footer labels should not overlap horizontally', async ({ page, isMobile }) => {
    test.skip(isMobile, 'footer row layout is a desktop mockup assertion');
    await page.goto('/');

    const items = page.locator('.collage__nav > *');
    const boxes = await items.evaluateAll((els) =>
      els.map((el) => el.getBoundingClientRect().toJSON())
    );

    for (let i = 0; i < boxes.length - 1; i++) {
      expect(boxes[i + 1].left).toBeGreaterThanOrEqual(boxes[i].right);
    }
  });
});

test.describe('Nav Drawer focus trap (item 7.12)', () => {
  test('closed drawer links should not be reachable by Tab', async ({ page }) => {
    await page.goto('/about');

    await expect(page.locator('#nav-drawer')).toHaveJSProperty('inert', true);
  });

  test('open drawer should release the focus trap', async ({ page }) => {
    await page.goto('/about');

    await page.locator('#nav-trigger').click();
    await expect(page.locator('#nav-drawer')).toHaveJSProperty('inert', false);
  });
});

test.describe('Nav Menu flower size (unified across routes)', () => {
  test('flower icon should keep the Archive size on Showcase', async ({ page, isMobile }) => {
    test.skip(isMobile, 'default flower size threshold is desktop-sized');
    await page.goto('/showcase/leticia-piercer');

    const trigger = page.locator('#nav-trigger');
    await expect(trigger).not.toHaveClass(/nav-trigger--compact/);

    const icon = page.locator('.nav-trigger__icon');
    await expect
      .poll(async () => {
        const box = await icon.boundingBox();
        return box?.width ?? 0;
      })
      .toBeGreaterThan(100);
  });

  test('flower icon should keep the default size elsewhere', async ({ page, isMobile }) => {
    test.skip(isMobile, 'default flower size threshold is desktop-sized');
    await page.goto('/archive');

    const icon = page.locator('.nav-trigger__icon');
    const box = await icon.boundingBox();

    expect(box?.width).toBeGreaterThan(100);
  });
});

test.describe('Return Button visual update (M6-02)', () => {
  // #539: a palavra do i18n sem caixa alta (diverge da prancha 11 por decisão do dono).
  test('word keeps the i18n casing, with a pixel first letter', async ({ page }) => {
    await page.goto('/showcase/leticia-piercer');

    const word = page.locator('#return-button .return-button__word');
    await expect(word).toHaveText('Voltar');
    await expect(word).toHaveCSS('text-transform', 'none');
    await expect(page.locator('#return-button .return-button__pixel')).toHaveText('V');
  });

  test('arrow should be a pixel SVG triangle, not the old arrow glyph', async ({ page }) => {
    await page.goto('/showcase/leticia-piercer');

    const arrow = page.locator('#return-button svg.return-button__arrow');
    await expect(arrow).toHaveAttribute('viewBox', '0 0 4 7');
    await expect(arrow).toHaveAttribute('shape-rendering', 'crispEdges');
    await expect(arrow).toHaveAttribute('aria-hidden', 'true');
    await expect(arrow.locator('path')).toHaveAttribute('fill', 'currentColor');
  });

  test('should be hidden on Home and visible on other routes', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('#return-button')).toHaveClass(/return-button--hidden/);

    await page.goto('/about');
    await expect(page.locator('#return-button')).not.toHaveClass(/return-button--hidden/);

    await page.goto('/archive');
    await expect(page.locator('#return-button')).not.toHaveClass(/return-button--hidden/);
  });

  test('should prefer browser history back over always linking Home', async ({ page }) => {
    await page.goto('/');
    // O menu aparece no estado "menu", depois de um gesto (#705).
    await openHomeMenu(page);
    await page.locator('.collage__nav a[href="/about"]').click();
    await expect(page).toHaveURL(/\/about/);

    await page.locator('#return-button').click();
    await expect(page).toHaveURL(/\/$/);
  });
});

// #707: a Home saiu do menu da flor e virou a casinha do canto superior direito
// (`home-button.spec.ts`). O primeiro item passa a ser o About me.
test.describe('Nav Drawer without Home (#707)', () => {
  test('About me is the first drawer link and no item points to /', async ({ page }) => {
    await page.goto('/archive');
    await page.locator('#nav-trigger').click();

    const firstLink = page.locator('.nav-drawer__link').first();
    await expect(firstLink).toHaveAttribute('data-nav-href', '/about');
    await expect(firstLink).toHaveAttribute('href', '/about');
    await expect(page.locator('.nav-drawer__link[data-nav-href="/"]')).toHaveCount(0);
    await expect(page.locator('.nav-drawer__link[href="/"]')).toHaveCount(0);
  });
});

interface DrawerLabel {
  /** `--halo-color` como o CSS o resolve. */
  halo: string;
  /** Cor pintada pelo filtro (`flood-color` resolvido do `<feFlood>`). */
  flood: string;
  /** Tinta: `color` resolvida da camada `.halo-title__fill`. */
  ink: string;
}

interface DrawerItem {
  href: string;
  tag: string;
  current: boolean;
  ariaCurrent: string | null;
  transform: string;
  /** Reforços visuais que o item atual não pode ter a mais que os outros (#628). */
  extras: string;
  labels: DrawerLabel[];
}

/** Lê do menu aberto, por item: estado de atual, `transform` e as cores de cada linha. */
function readDrawerItems(page: Page): Promise<DrawerItem[]> {
  return page.locator('.nav-drawer__link').evaluateAll((els) =>
    els.map((el) => {
      const s = getComputedStyle(el);
      return {
        href: el.getAttribute('data-nav-href') ?? '',
        tag: el.localName,
        current: el.classList.contains('nav-drawer__link--current'),
        ariaCurrent: el.getAttribute('aria-current'),
        transform: s.transform,
        extras: [s.filter, s.boxShadow, s.outlineStyle, s.textDecorationLine].join(' | '),
        labels: [...el.querySelectorAll(':scope > .halo-title')].map((t) => {
          const flood = t.querySelector('[data-halo-flood]');
          const fill = t.querySelector('.halo-title__fill');
          return {
            halo: getComputedStyle(t).getPropertyValue('--halo-color'),
            flood: flood ? getComputedStyle(flood).floodColor : '',
            ink: fill ? getComputedStyle(fill).color : '',
          };
        }),
      };
    })
  );
}

/**
 * Item atual: classe, `aria-current`, a outra cor e 120%; os demais, sem os dois, com a cor do
 * fundo e sem `transform`. Confere a variável e a cor pintada pelo filtro.
 */
function expectDrawerItem(
  item: DrawerItem,
  currentHref: string | null,
  bg: PageBg,
  sections = false
): void {
  const isCurrent = item.href === currentHref;
  const { halo: bgHalo, ink } = isCurrent ? DRAWER_COLORS[bg].current : DRAWER_COLORS[bg].other;
  const halo = sections && !isCurrent ? SECTION_COLORS[item.href] : bgHalo;
  expect(item.current, item.href).toBe(isCurrent);
  expect(item.ariaCurrent, item.href).toBe(isCurrent ? 'page' : null);
  expect(item.tag, item.href).toBe(isCurrent ? 'span' : 'a');
  expect(item.transform, item.href).toBe(isCurrent ? CURRENT_TRANSFORM : 'none');
  expect(item.labels.length, item.href).toBeGreaterThan(0);
  for (const label of item.labels) {
    expect(hex(label.halo), `${item.href} --halo-color`).toBe(halo.hex);
    expect(label.flood, `${item.href} feFlood`).toBe(halo.rgb);
    expect(label.ink, `${item.href} tinta`).toBe(ink);
    expect(hex(label.halo), `${item.href}: nenhum halo branco puro`).not.toBe('#ffffff');
  }
}

/** Espera o `transform` do item atual assentar (a troca de classe passa pela transição). */
async function settleCurrentScale(page: Page) {
  const current = page.locator('.nav-drawer__link--current');
  if ((await current.count()) > 0) {
    await expect(current).toHaveCSS('transform', CURRENT_TRANSFORM);
  }
}

const DRAWER_ROUTES: ReadonlyArray<{
  path: string;
  current: string | null;
  bg: PageBg;
  /** Itens nas cores das seções (#847). */
  sections?: true;
}> = [
  { path: '/archive', current: '/archive', bg: 'light' },
  { path: '/branding', current: '/branding', bg: 'light', sections: true },
  { path: '/trabalhos', current: '/trabalhos', bg: 'light', sections: true },
  { path: '/colagens', current: '/colagens', bg: 'light' },
  { path: '/showcase/langart', current: '/branding', bg: 'light', sections: true },
  { path: '/showcase/djs-gostosas', current: '/trabalhos', bg: 'light', sections: true },
  { path: '/en/archive', current: '/archive', bg: 'light' },
  { path: '/about', current: '/about', bg: 'pink' },
  { path: '/en/about', current: '/about', bg: 'pink' },
  { path: '/contato', current: '/contato', bg: 'black' },
  { path: '/en/contato', current: '/contato', bg: 'black' },
  { path: '/rota-que-nao-existe', current: null, bg: 'dark' },
];

/**
 * Abre o menu em `path` (fundo `bg`) e confere todos os itens: exatamente um atual (nenhum na
 * 404), as cores e o tamanho de cada um, as duas linhas de "Trabalhos / Selecionados" e nenhum
 * reforço visual a mais no atual.
 */
async function expectDrawerRoute(
  page: Page,
  path: string,
  current: string | null,
  bg: PageBg,
  sections = false
) {
  await page.goto(path);
  await expect(page.locator('body')).toHaveAttribute('data-bg-color', bg);
  await openDrawer(page);
  await settleCurrentScale(page);

  const items = await readDrawerItems(page);
  expect(items).toHaveLength(6);
  // Exatamente um item atual (nenhum na 404).
  expect(items.filter((item) => item.current).map((item) => item.href)).toEqual(
    current ? [current] : []
  );
  for (const item of items) {
    expectDrawerItem(item, current, bg, sections);
  }
  // As duas linhas de "Trabalhos / Selecionados" têm sempre a mesma cor.
  const trabalhos = items.find((item) => item.href === '/trabalhos');
  expect(trabalhos?.labels).toHaveLength(2);
  // Sem reforço no item atual: nada de filtro, sombra, contorno nem sublinhado a mais.
  const currentItem = items.find((item) => item.current);
  const otherItem = items.find((item) => !item.current);
  if (currentItem && otherItem) {
    expect(currentItem.extras).toBe(otherItem.extras);
  }
}

test.describe('Menu da flor: halo pela cor da página e item atual invertido (#628)', () => {
  test.use({ viewport: { width: 1920, height: 1080 } });

  for (const bg of ['light', 'pink', 'black', 'dark'] as const) {
    test(`halos no fundo ${bg}`, async ({ page, isMobile }) => {
      test.skip(isMobile, 'medido a 1920 × 1080');
      test.setTimeout(90_000);
      for (const { path, current, sections } of DRAWER_ROUTES.filter((route) => route.bg === bg)) {
        await test.step(path, () => expectDrawerRoute(page, path, current, bg, sections));
      }
    });
  }
});

test.describe('Nav Drawer disables the current-route item', () => {
  test('About item is not a link and uses the pink current halo when already on /about', async ({
    page,
    isMobile,
  }) => {
    await page.goto('/about');
    await openDrawer(page);

    const current = page.locator('.nav-drawer__link[data-nav-href="/about"]');
    const other = page.locator('.nav-drawer__link[data-nav-href="/archive"]');

    await expect(current).toHaveClass(/nav-drawer__link--current/);
    // Não é link (#548): `<span aria-current>`, fora do Tab como antes.
    await expect(current).toHaveJSProperty('localName', 'span');
    await expect(current).toHaveAttribute('aria-current', 'page');
    await expect(current).toHaveJSProperty('tabIndex', -1);
    await expect(current).not.toHaveAttribute('href');
    await expect(current).toHaveCSS('pointer-events', 'none');
    // Seta do site (`--cursor-gabi`, o `default` do `global.scss`, #544), não a mão dos links. No
    // toque não há cursor: os tokens só existem com um ponteiro fino (#602).
    if (!isMobile) {
      await expect(current).toHaveCSS('cursor', /cursor\.png.*, auto$/);
    }
    await expect(current).toHaveCSS('opacity', '1');
    await expect(current).toHaveCSS('filter', 'none');
    // O estado atual não depende só da cor: 120% maior (#628).
    await expect(current).toHaveCSS('transform', CURRENT_TRANSFORM);

    // No fundo rosa do About, o atual tem o halo rosa e os demais o branco do site.
    const currentHalo = await current
      .locator('.halo-title')
      .first()
      .evaluate((el) => getComputedStyle(el).getPropertyValue('--halo-color').trim());
    expect(hex(currentHalo)).toBe(PINK.hex);

    await expect(other).toHaveAttribute('href', '/archive');
    await expect(other).not.toHaveClass(/nav-drawer__link--current/);
    if (!isMobile) {
      await expect(other).toHaveCSS('cursor', /cursor-hand\.png.*, pointer$/);
    }
    await expect(other).toHaveCSS('transform', 'none');

    const hrefs = await page
      .locator('#nav-drawer a[href]')
      .evaluateAll((els) => els.map((el) => el.getAttribute('href')));
    expect(hrefs).not.toContain('/about');
  });

  test('current item keeps 120% under the pointer; the others keep the hover scale', async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, 'hover de mouse');
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto('/archive');
    await openDrawer(page);

    const current = page.locator('.nav-drawer__link--current');
    const other = page.locator('.nav-drawer__link[data-nav-href="/about"]');
    await expect(current).toHaveCSS('transform', CURRENT_TRANSFORM);

    // Com `pointer-events: none` o `:hover` nunca chega ao atual; liga os eventos só aqui para
    // provar que a regra do atual também vence o `scale(1.05)` do hover.
    // Sem a transição de `transform`: senão a primeira leitura depois do hover ainda veria o
    // 1.2 do repouso mesmo se o `scale(1.05)` do hover vencesse.
    await current.evaluate((el) => {
      (el as HTMLElement).style.pointerEvents = 'auto';
      (el as HTMLElement).style.transition = 'none';
    });
    await current.hover();
    await expect(current).toHaveCSS('transform', CURRENT_TRANSFORM);

    await other.hover();
    await expect(other).toHaveCSS('transform', HOVER_TRANSFORM);
  });

  test('current Colagens item uses the site-white halo, not grayscale', async ({ page }) => {
    await page.goto('/colagens');
    await openDrawer(page);

    const current = page.locator('.nav-drawer__link[data-nav-href="/colagens"]');
    const other = page.locator('.nav-drawer__link[data-nav-href="/archive"]');

    await expect(current).toHaveClass(/nav-drawer__link--current/);
    await expect(current).toHaveCSS('opacity', '1');
    await expect(current).toHaveCSS('filter', 'none');

    const [currentHalo, otherHalo] = await Promise.all([
      current
        .locator('.halo-title')
        .first()
        .evaluate((el) => getComputedStyle(el).getPropertyValue('--halo-color').trim()),
      other
        .locator('.halo-title')
        .first()
        .evaluate((el) => getComputedStyle(el).getPropertyValue('--halo-color').trim()),
    ]);
    expect(hex(currentHalo)).toBe(SITE_WHITE.hex);
    expect(hex(otherHalo)).toBe(PINK.hex);
  });

  test('Archive, Colagens, Branding, Trabalhos and Contato disable their own item', async ({
    page,
  }) => {
    const routes = ['/archive', '/colagens', '/branding', '/trabalhos', '/contato'] as const;

    for (const path of routes) {
      await page.goto(path);
      await openDrawer(page);

      const current = page.locator(`.nav-drawer__link[data-nav-href="${path}"]`);
      await expect(current).toHaveClass(/nav-drawer__link--current/);
      await expect(current).not.toHaveAttribute('href');
      await expect(page.locator('.nav-drawer__link[data-nav-href="/about"]')).toHaveAttribute(
        'href',
        '/about'
      );
    }
  });

  test('showcase under Branding disables Branding, not Trabalhos', async ({ page }) => {
    await page.goto('/showcase/langart');
    await openDrawer(page);

    const branding = page.locator('.nav-drawer__link[data-nav-href="/branding"]');
    const trabalhos = page.locator('.nav-drawer__link[data-nav-href="/trabalhos"]');

    await expect(page.locator('body')).toHaveAttribute('data-nav-current', '/branding');
    await expect(branding).toHaveClass(/nav-drawer__link--current/);
    await expect(branding).not.toHaveAttribute('href');
    await expect(trabalhos).toHaveAttribute('href', '/trabalhos');
  });

  test('showcase under Trabalhos disables Trabalhos, not Branding', async ({ page }) => {
    await page.goto('/showcase/djs-gostosas');
    await openDrawer(page);

    const branding = page.locator('.nav-drawer__link[data-nav-href="/branding"]');
    const trabalhos = page.locator('.nav-drawer__link[data-nav-href="/trabalhos"]');

    await expect(page.locator('body')).toHaveAttribute('data-nav-current', '/trabalhos');
    await expect(trabalhos).toHaveClass(/nav-drawer__link--current/);
    await expect(trabalhos).not.toHaveAttribute('href');
    await expect(branding).toHaveAttribute('href', '/branding');
  });

  test('persisted drawer re-syncs the current item across client-side navigation', async ({
    page,
  }) => {
    await page.goto('/about');
    await openDrawer(page);
    await expect(page.locator('.nav-drawer__link[data-nav-href="/about"]')).not.toHaveAttribute(
      'href'
    );

    await navigateViaDrawer(page, '/archive');

    await openDrawer(page);
    await expect(page.locator('.nav-drawer__link[data-nav-href="/archive"]')).toHaveClass(
      /nav-drawer__link--current/
    );
    await expect(page.locator('.nav-drawer__link[data-nav-href="/archive"]')).not.toHaveAttribute(
      'href'
    );
    await expect(page.locator('.nav-drawer__link[data-nav-href="/about"]')).toHaveAttribute(
      'href',
      '/about'
    );

    const [archiveHalo, aboutHalo] = await Promise.all([
      page
        .locator('.nav-drawer__link[data-nav-href="/archive"] .halo-title')
        .first()
        .evaluate((el) => getComputedStyle(el).getPropertyValue('--halo-color').trim()),
      page
        .locator('.nav-drawer__link[data-nav-href="/about"] .halo-title')
        .first()
        .evaluate((el) => getComputedStyle(el).getPropertyValue('--halo-color').trim()),
    ]);
    expect(hex(archiveHalo)).toBe(SITE_WHITE.hex);
    expect(hex(aboutHalo)).toBe(PINK.hex);
  });
});

test.describe('Menu persistido troca o halo junto com o fundo (#628)', () => {
  /**
   * O `<nav>` é persistido entre rotas e a cor sai do `body[data-bg-color]` da rota nova, só
   * com CSS. Nenhum halo, tinta nem tamanho pode ficar com o estado da rota anterior.
   */
  test('archive → about → contato → archive, sem recarga', async ({ page }) => {
    await page.goto('/archive');
    // Marca a janela: some se a página recarregar.
    await page.evaluate(() => {
      (window as unknown as { __noReload628?: boolean }).__noReload628 = true;
    });

    const steps: ReadonlyArray<{ href: string; bg: PageBg }> = [
      { href: '/about', bg: 'pink' },
      { href: '/contato', bg: 'black' },
      { href: '/archive', bg: 'light' },
    ];
    // Cada volta termina com o menu aberto na rota nova, de onde sai o próximo clique.
    await openDrawer(page);
    for (const { href, bg } of steps) {
      await navigateViaDrawer(page, href);
      await expect(page.locator('body')).toHaveAttribute('data-bg-color', bg);
      await openDrawer(page);
      await settleCurrentScale(page);
      // A transição de `transform` dos que deixaram de ser atuais também termina.
      await expect
        .poll(() =>
          page
            .locator('.nav-drawer__link:not(.nav-drawer__link--current)')
            .evaluateAll((els) => els.map((el) => getComputedStyle(el).transform))
        )
        .toEqual(Array(5).fill('none'));

      for (const item of await readDrawerItems(page)) {
        expectDrawerItem(item, href, bg);
      }
    }

    // Voltou ao Archive: o Contato tem de novo a tinta escura e o tamanho normal.
    const contato = (await readDrawerItems(page)).find((item) => item.href === '/contato');
    expect(contato?.labels.map((label) => label.ink)).toEqual([INK_DARK]);
    expect(contato?.transform).toBe('none');
    expect(
      await page.evaluate(() => (window as unknown as { __noReload628?: boolean }).__noReload628)
    ).toBe(true);
  });
});

interface HaloBox {
  href: string;
  current: boolean;
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * Caixa do halo de cada item: a camada `.halo-title__halo` (já com o `transform` do item)
 * aumentada pelo raio do `feMorphology`, que também cresce com a escala do item.
 */
function readHaloBoxes(page: Page): Promise<HaloBox[]> {
  return page.locator('.nav-drawer__link').evaluateAll((els) =>
    els.map((el) => {
      const transform = getComputedStyle(el).transform;
      const scale = transform === 'none' ? 1 : new DOMMatrixReadOnly(transform).a;
      const box = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
      for (const title of el.querySelectorAll(':scope > .halo-title')) {
        const layer = title.querySelector('.halo-title__halo');
        const morph = title.querySelector('[data-halo-morph]');
        if (!layer || !morph) {
          continue;
        }
        const r = layer.getBoundingClientRect();
        const radius = Number(morph.getAttribute('radius')) * scale;
        box.left = Math.min(box.left, r.left - radius);
        box.top = Math.min(box.top, r.top - radius);
        box.right = Math.max(box.right, r.right + radius);
        box.bottom = Math.max(box.bottom, r.bottom + radius);
      }
      return {
        href: el.getAttribute('data-nav-href') ?? '',
        current: el.classList.contains('nav-drawer__link--current'),
        ...box,
      };
    })
  );
}

test.describe('Item atual a 120% não encosta nos vizinhos (#628)', () => {
  for (const viewport of [
    { width: 1920, height: 1080 },
    { width: 1440, height: 900 },
    { width: 1280, height: 800 },
    { width: 390, height: 844 },
  ]) {
    test(`${viewport.width} × ${viewport.height}`, async ({ page, isMobile }) => {
      test.skip(isMobile, 'viewport fixada');
      test.setTimeout(90_000);
      await page.setViewportSize(viewport);
      for (const path of ['/about', '/archive', '/branding', '/trabalhos', '/contato']) {
        await test.step(path, async () => {
          await page.goto(path);
          await page.evaluate(() => document.fonts.ready);
          await openDrawer(page);
          await settleCurrentScale(page);
          // O `halo-title.ts` troca o raio do markup (10) pelo medido, com duas casas.
          await expect
            .poll(() =>
              page
                .locator('.nav-drawer [data-halo-morph]')
                .evaluateAll((els) => els.map((el) => el.getAttribute('radius')))
            )
            .not.toContain('10');

          const boxes = await readHaloBoxes(page);
          const current = boxes.find((box) => box.current);
          expect(current, `item atual em ${path}`).toBeDefined();
          for (const other of boxes.filter((box) => !box.current)) {
            const overlap =
              current !== undefined &&
              current.left < other.right &&
              other.left < current.right &&
              current.top < other.bottom &&
              other.top < current.bottom;
            expect(overlap, `${path}: halo do atual cruza o de ${other.href}`).toBe(false);
          }
        });
      }
    });
  }
});
