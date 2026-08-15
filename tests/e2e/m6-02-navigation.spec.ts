import { expect, test } from '@playwright/test';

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
      // Os itens estão em uma única linha (flex-direction: row): o próximo
      // item só pode começar depois que o atual termina.
      expect(boxes[i + 1].left).toBeGreaterThanOrEqual(boxes[i].right);
    }
  });

  test('trabalhos selecionados stack matches home (z-index, left offset, gap)', async ({
    page,
  }) => {
    await page.goto('/archive');
    await page.locator('#nav-trigger').click();
    await expect(page.locator('#nav-drawer')).toHaveClass(/is-open/);

    const link = page.locator('.nav-drawer__link[href="/trabalhos"]');
    const top = link.locator('.halo-title').first();
    const bottom = link.locator('.halo-title').nth(1);

    const metrics = await Promise.all([
      top.evaluate((el) => {
        const s = getComputedStyle(el);
        return { zIndex: Number(s.zIndex), halo: s.getPropertyValue('--halo-color').trim() };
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

    expect(topMetrics.zIndex).toBeGreaterThan(bottomMetrics.zIndex);
    // Home: (0.94 − 1) × 150px = −9px.
    expect(bottomMetrics.marginTop).toBeCloseTo(-9, 0);
    // Home: translateX(−1 × size token) — matrix e* deve ser negativo.
    expect(bottomMetrics.transform).toMatch(/matrix\(/);
    const tx = Number(bottomMetrics.transform.split(',')[4]);
    expect(tx).toBeLessThan(0);
    // Outlier do drawer permanece o rosa padrão (não o verde da Home).
    expect(topMetrics.halo.toLowerCase()).toBe('#fdc5f6');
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
  test('text should render in upper case', async ({ page }) => {
    await page.goto('/showcase/leticia-piercer');

    const text = page.locator('#return-button .return-button__text');
    await expect(text).toHaveCSS('text-transform', 'uppercase');
  });

  test('arrow should be a CSS triangle, not the old arrow glyph', async ({ page }) => {
    await page.goto('/showcase/leticia-piercer');

    const arrow = page.locator('#return-button .return-button__arrow');
    await expect(arrow).toHaveText('');
    await expect(arrow).toHaveCSS('border-right-style', 'solid');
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
    await page.locator('.collage__nav a[href="/about"]').dispatchEvent('click');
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
    await expect(firstLink).toHaveAttribute('href', '/');
    await expect(firstLink).toContainText(/Home/i);
  });
});

test.describe('Menu label halo follows the page background (M6-02)', () => {
  /**
   * Sobre o rosa do About, o halo precisa ficar claro para manter contraste
   * (mockup 04). Em qualquer outra rota de fundo claro/escuro, o halo
   * permanece o rosa padrão do componente. HaloTitle expõe a cor em
   * `--halo-color` (SVG flood), não mais em `::before` do DynamicTitle.
   */
  test('should use the light halo on the pink About background', async ({ page }) => {
    await page.goto('/about');

    const color = await page
      .locator('.nav-drawer__link[href="/about"] .halo-title')
      .evaluate((el) => getComputedStyle(el).getPropertyValue('--halo-color').trim());

    expect(color.toLowerCase()).toBe('#fdf1fb');
  });

  test('should keep the default pink halo on the Archive route', async ({ page }) => {
    await page.goto('/archive');

    const color = await page
      .locator('.nav-drawer__link[href="/archive"] .halo-title')
      .evaluate((el) => getComputedStyle(el).getPropertyValue('--halo-color').trim());

    // Default do HaloTitle / token de outline (`#FDC5F6`).
    expect(color.toLowerCase()).toBe('#fdc5f6');
  });
});
