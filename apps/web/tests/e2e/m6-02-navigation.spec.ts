import { expect, test } from './fixtures/test';

/**
 * Halo do NavDrawer (#30): branco nos rótulos; no item atual, o rosa claro do
 * "About me" da Home (`lib/home-nav.ts`), não o `$color-accent` (#267, #387).
 */
const DRAWER_HALO = '#ffffff';
const DRAWER_HALO_CURRENT = '#f795e6';

/** `#fff` → `#ffffff`, lower-case: o minificador pode encurtar o hex. */
function hex(value: string): string {
  const v = value.trim().toLowerCase();
  return /^#[0-9a-f]{3}$/.test(v) ? `#${[...v.slice(1)].map((c) => c + c).join('')}` : v;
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

    expect(boxes).toHaveLength(7);

    for (let i = 0; i < boxes.length - 1; i++) {
      // Em linha (tela larga) o próximo item começa depois que o atual termina;
      // em coluna (#294, #308), abaixo dele.
      const apart = boxes[i + 1].left >= boxes[i].right || boxes[i + 1].top >= boxes[i].bottom;
      expect(apart, `item ${i + 1} sobrepõe o item ${i}`).toBe(true);
    }
  });

  test('trabalhos selecionados stack matches home (z-index, left offset, gap)', async ({
    page,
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
    // Mesmo leading da Home: (0.875 − 1) × 150px = −18,75px (#510).
    expect(bottomMetrics.marginTop).toBeCloseTo(-18.75, 1);
    // Home: translateX(−1 × size token) — matrix e* deve ser negativo.
    expect(bottomMetrics.transform).toMatch(/matrix\(/);
    const tx = Number(bottomMetrics.transform.split(',')[4]);
    expect(tx).toBeLessThan(0);
    // Item inativo: halo branco (não o verde da Home).
    expect(hex(topMetrics.halo)).toBe(DRAWER_HALO);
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
    await page.locator('.collage__nav a[href="/about"]').click();
    await expect(page).toHaveURL(/\/about/);

    await page.locator('#return-button').click();
    await expect(page).toHaveURL(/\/$/);
  });
});

test.describe('Nav Drawer includes Home as first item', () => {
  test('Home should be the first drawer link and point to /', async ({ page }) => {
    await page.goto('/about');
    await page.locator('#nav-trigger').click();

    const firstLink = page.locator('.nav-drawer__link').first();
    await expect(firstLink).toHaveAttribute('data-nav-href', '/');
    await expect(firstLink).toHaveAttribute('href', '/');
    await expect(firstLink).toContainText(/Home/i);
  });
});

test.describe('Menu label halo is white on every route (#30)', () => {
  /**
   * Os rótulos do NavDrawer têm halo branco em qualquer fundo (rosa do
   * About, claro do Archive, preto do Contato). HaloTitle expõe a cor em
   * `--halo-color` (SVG flood). O item atual fica rosa (ver abaixo, #387).
   */
  for (const [path, href] of [
    ['/about', '/archive'],
    ['/archive', '/colagens'],
    ['/contato', '/branding'],
  ] as const) {
    test(`inactive items use the white halo on ${path}`, async ({ page }) => {
      await page.goto(path);

      const color = await page
        .locator(`.nav-drawer__link[data-nav-href="${href}"] .halo-title`)
        .first()
        .evaluate((el) => getComputedStyle(el).getPropertyValue('--halo-color'));

      expect(hex(color)).toBe(DRAWER_HALO);
    });
  }
});

test.describe('Nav Drawer disables the current-route item', () => {
  async function openDrawer(page: import('@playwright/test').Page) {
    await page.locator('#nav-trigger').click();
    await expect(page.locator('#nav-drawer')).toHaveClass(/is-open/);
  }

  test('About item is not a link and uses the pink current halo when already on /about', async ({
    page,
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
    await expect(current).toHaveCSS('opacity', '1');
    await expect(current).toHaveCSS('filter', 'none');

    const currentHalo = await current
      .locator('.halo-title')
      .first()
      .evaluate((el) => getComputedStyle(el).getPropertyValue('--halo-color').trim());
    expect(hex(currentHalo)).toBe(DRAWER_HALO_CURRENT);

    await expect(other).toHaveAttribute('href', '/archive');
    await expect(other).not.toHaveClass(/nav-drawer__link--current/);

    const hrefs = await page
      .locator('#nav-drawer a[href]')
      .evaluateAll((els) => els.map((el) => el.getAttribute('href')));
    expect(hrefs).not.toContain('/about');
  });

  test('current Colagens item uses the pink halo, not grayscale', async ({ page }) => {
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
    expect(hex(currentHalo)).toBe(DRAWER_HALO_CURRENT);
    expect(hex(otherHalo)).toBe(DRAWER_HALO);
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
      await expect(page.locator('.nav-drawer__link[data-nav-href="/"]')).toHaveAttribute(
        'href',
        '/'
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

    await page.locator('.nav-drawer__link[href="/archive"]').click();
    await expect(page).toHaveURL(/\/archive/);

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
    expect(hex(archiveHalo)).toBe(DRAWER_HALO_CURRENT);
    expect(hex(aboutHalo)).toBe(DRAWER_HALO);
  });
});

interface DrawerItem {
  href: string;
  current: boolean;
  ariaCurrent: string | null;
  halos: string[];
}

/** Lê do menu aberto, por item: `data-nav-href`, estado de atual e o halo de cada linha. */
function readDrawerItems(page: import('@playwright/test').Page): Promise<DrawerItem[]> {
  return page.locator('.nav-drawer__link').evaluateAll((els) =>
    els.map((el) => ({
      href: el.getAttribute('data-nav-href') ?? '',
      current: el.classList.contains('nav-drawer__link--current'),
      ariaCurrent: el.getAttribute('aria-current'),
      halos: [...el.querySelectorAll('.halo-title')].map((t) =>
        getComputedStyle(t).getPropertyValue('--halo-color')
      ),
    }))
  );
}

/** Item atual: classe, `aria-current` e halo rosa; os demais, sem os dois e com halo branco. */
function expectDrawerItem(item: DrawerItem, currentHref: string): void {
  const isCurrent = item.href === currentHref;
  const halo = isCurrent ? DRAWER_HALO_CURRENT : DRAWER_HALO;
  expect(item.current, item.href).toBe(isCurrent);
  expect(item.ariaCurrent, item.href).toBe(isCurrent ? 'page' : null);
  expect(item.halos.length, item.href).toBeGreaterThan(0);
  expect(item.halos.map(hex), item.href).toEqual(item.halos.map(() => halo));
}

test.describe('Current menu item is pink in both languages (#387)', () => {
  /**
   * O item da página atual tem o halo rosa claro (`#f795e6`) e os demais o
   * branco, em PT e em `/en`. `data-nav-href` não leva o prefixo de idioma, e
   * "Trabalhos / Selecionados" tem um `.halo-title` por linha (as duas rosa).
   */
  for (const [path, currentHref, currentLines] of [
    ['/archive', '/archive', 1],
    ['/en/about', '/about', 1],
    ['/trabalhos', '/trabalhos', 2],
  ] as const) {
    test(`only the current item has the pink halo on ${path}`, async ({ page }) => {
      await page.goto(path);
      await page.locator('#nav-trigger').click();
      await expect(page.locator('#nav-drawer')).toHaveClass(/is-open/);

      const items = await readDrawerItems(page);
      expect(items.length).toBeGreaterThan(1);
      const current = items.filter((item) => item.current);
      expect(current.map((item) => item.href)).toEqual([currentHref]);
      expect(current[0].halos).toHaveLength(currentLines);
      for (const item of items) {
        expectDrawerItem(item, currentHref);
      }
    });
  }
});
