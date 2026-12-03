import { expect, test } from './fixtures/test';

// Variantes da flor (#355, tela `ICONES MENU` do Figma).
const OUTLINE_DARK = /nav-trigger--outline-dark/;
const OUTLINE_LIGHT = /nav-trigger--outline-light/;
const OUTLINE_PINK = /nav-trigger--outline-pink/;

/** Cor que o filtro de contorno da flor pinta (`feFlood` do filtro que o ícone usa). */
async function flowerOutlineColor(page: import('@playwright/test').Page): Promise<string> {
  return page.locator('.nav-trigger__icon').evaluate((icon) => {
    const id = getComputedStyle(icon).filter.match(/#([\w-]+)/)?.[1];
    const flood = id ? document.getElementById(id)?.querySelector('feFlood') : null;
    return flood?.getAttribute('flood-color') ?? 'sem filtro';
  });
}
const HIDDEN_WRAPPER = /nav-menu-wrapper--hidden/;

test.describe('Nav Menu background awareness', () => {
  // #627: na `/contato` (preto puro), a flor é só o contorno rosa, como na página 16 do portfólio.
  test('uses the pink outline flower on the black Contato background', async ({ page }) => {
    await page.goto('/contato');

    await expect(page.locator('#nav-trigger')).toHaveClass(OUTLINE_PINK);
    await expect(page.locator('#nav-trigger')).not.toHaveClass(OUTLINE_LIGHT);
    await expect(page.locator('.nav-trigger__icon')).toHaveCSS(
      'filter',
      /url\("?#nav-flower-outline-pink"?\)/
    );
    expect(await flowerOutlineColor(page)).toBe('#ffc6f8');
  });

  test('keeps the white outline flower on the dark 404', async ({ page }) => {
    await page.goto('/rota-que-nao-existe');

    await expect(page.locator('#nav-trigger')).toHaveClass(OUTLINE_LIGHT);
    await expect(page.locator('#nav-trigger')).not.toHaveClass(OUTLINE_PINK);
    await expect(page.locator('.nav-trigger__icon')).toHaveCSS(
      'filter',
      /url\("?#nav-flower-outline-light"?\)/
    );
    expect(await flowerOutlineColor(page)).toBe('#f5f5f0');
  });

  test('uses the black outline flower on the pink About background', async ({ page }) => {
    await page.goto('/about');

    await expect(page.locator('#nav-trigger')).toHaveClass(OUTLINE_DARK);
    await expect(page.locator('#nav-trigger')).not.toHaveClass(OUTLINE_LIGHT);
    await expect(page.locator('.nav-trigger__icon')).toHaveCSS(
      'filter',
      /url\("?#nav-flower-outline-dark"?\)/
    );
  });

  test('uses the filled pink flower on a light background route', async ({ page }) => {
    await page.goto('/archive');

    await expect(page.locator('#nav-trigger')).not.toHaveClass(OUTLINE_DARK);
    await expect(page.locator('#nav-trigger')).not.toHaveClass(OUTLINE_LIGHT);
    await expect(page.locator('.nav-trigger__icon')).toHaveCSS('filter', 'none');
  });

  test('flower trigger has no halo outline', async ({ page }) => {
    await page.goto('/about');

    await expect(page.locator('#nav-trigger')).not.toHaveClass(/has-outlier/);
    const filter = await page
      .locator('.nav-trigger__icon')
      .evaluate((el) => getComputedStyle(el).filter);
    expect(filter).not.toMatch(/drop-shadow/i);
  });

  /**
   * O caso que realmente importa. O `NavMenu` é `transition:persist`ado: o
   * script dele roda uma única vez e não é reexecutado nas trocas de rota, então
   * a sincronização só acontece se estiver pendurada em `astro:page-load`.
   * Um teste que só fizesse carga direta passaria mesmo com essa ligação ausente.
   */
  test('should keep the persisted trigger in sync across client-side navigation', async ({
    page,
  }) => {
    await page.goto('/about');
    await expect(page.locator('#nav-trigger')).toHaveClass(OUTLINE_DARK);

    await page.locator('#nav-trigger').click();
    await page.locator('.nav-drawer__link[href="/contato"]').click();

    await expect(page).toHaveURL(/\/contato/);
    await expect(page.locator('#nav-trigger')).toHaveClass(OUTLINE_PINK);
    await expect(page.locator('#nav-trigger')).not.toHaveClass(OUTLINE_DARK);

    await page.locator('#nav-trigger').click();
    await page.locator('.nav-drawer__link[href="/archive"]').click();

    await expect(page).toHaveURL(/\/archive/);
    await expect(page.locator('#nav-trigger')).not.toHaveClass(OUTLINE_PINK);
    await expect(page.locator('#nav-trigger')).not.toHaveClass(OUTLINE_DARK);

    await page.locator('#nav-trigger').click();
    await page.locator('.nav-drawer__link[href="/about"]').click();

    await expect(page).toHaveURL(/\/about/);
    await expect(page.locator('#nav-trigger')).toHaveClass(OUTLINE_DARK);
  });
});

/**
 * Tamanho da flor de antes da #355, a pedido do dono (#388): ícone de 120 × 120
 * dentro do botão com 8 px de respiro, no canto de `$gutter`
 * (`clamp(16px, 2vw, 32px)`), como o botão de voltar do outro canto: botão de
 * 136 × 136, medido igual no build de antes da #355.
 */
const FLOWER_SIZES = [
  { width: 1920, height: 1080, gutter: 32 },
  { width: 1280, height: 657, gutter: 25.6 },
  { width: 1024, height: 576, gutter: 20.48 },
] as const;

for (const { width, height, gutter } of FLOWER_SIZES) {
  test.describe(`Nav Menu flower size at ${width} × ${height} (#388)`, () => {
    test.use({ viewport: { width, height } });

    for (const route of ['/archive', '/about', '/contato']) {
      test(`flower button is 136 × 136 at the gutter on ${route}`, async ({ page, isMobile }) => {
        test.skip(isMobile, 'medidas do desktop');
        await page.goto(route);

        const button = await page.locator('#nav-trigger').boundingBox();
        expect(button).not.toBeNull();
        expect(Math.abs((button?.x ?? 0) - gutter)).toBeLessThanOrEqual(1);
        expect(Math.abs((button?.y ?? 0) - gutter)).toBeLessThanOrEqual(1);
        expect(Math.abs((button?.width ?? 0) - 136)).toBeLessThanOrEqual(1);
        expect(Math.abs((button?.height ?? 0) - 136)).toBeLessThanOrEqual(1);

        const icon = await page.locator('.nav-trigger__icon').boundingBox();
        expect(icon).not.toBeNull();
        expect(Math.abs((icon?.x ?? 0) - (gutter + 8))).toBeLessThanOrEqual(1);
        expect(Math.abs((icon?.y ?? 0) - (gutter + 8))).toBeLessThanOrEqual(1);
        expect(Math.abs((icon?.width ?? 0) - 120)).toBeLessThanOrEqual(1);
        expect(Math.abs((icon?.height ?? 0) - 120)).toBeLessThanOrEqual(1);
      });
    }
  });
}

/**
 * Menu aberto no desktop: uma linha à direita da flor, centrada na altura do
 * botão, com a letra da #355. Os 7 itens do site cabem na tela.
 */
test.describe('Nav Menu open row at 1920 × 1080', () => {
  test.use({ viewport: { width: 1920, height: 1080 } });

  test('open menu is one row right of the flower, centred on it', async ({ page, isMobile }) => {
    test.skip(isMobile, 'medidas do desktop');
    await page.goto('/archive');
    await page.locator('#nav-trigger').click();
    await expect
      .poll(() => page.locator('#nav-drawer').evaluate((el) => getComputedStyle(el).opacity))
      .toBe('1');

    const button = await page.locator('#nav-trigger').boundingBox();
    const band = await page.locator('#nav-drawer').boundingBox();
    expect(button).not.toBeNull();
    expect(band).not.toBeNull();
    if (!button || !band) {
      return;
    }
    expect(band.x).toBeGreaterThanOrEqual(button.x + button.width);
    const buttonCentre = button.y + button.height / 2;
    expect(Math.abs(band.y + band.height / 2 - buttonCentre)).toBeLessThanOrEqual(3);

    const items = await page
      .locator('.nav-drawer__item')
      .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON() as DOMRect));
    expect(items).toHaveLength(7);
    for (const [i, item] of items.entries()) {
      // Uma linha: cada item à direita do anterior, sem sair da tela nem sobrepor a flor.
      expect(item.left).toBeGreaterThanOrEqual(button.x + button.width);
      expect(item.right).toBeLessThanOrEqual(1920 - 32);
      if (i > 0) {
        expect(item.left).toBeGreaterThan(items[i - 1].right);
      }
    }
    // Letra maior que o `xl` antigo (32 px), da #355.
    const fontSize = await page
      .locator('.nav-drawer__link[data-nav-href="/archive"] .dynamic-title__display')
      .first()
      .evaluate((el) => Number.parseFloat(getComputedStyle(el).fontSize));
    expect(fontSize).toBeGreaterThan(40);
  });
});

test.describe('Nav Menu flower keeps its size on medium screens (#355)', () => {
  test.use({ viewport: { width: 1024, height: 576 } });

  test('the drawer row does not shrink the flower button', async ({ page, isMobile }) => {
    test.skip(isMobile, 'medidas do desktop');
    await page.goto('/archive');

    // Ícone de 120 px + 8 px de respiro de cada lado; sem o `flex-shrink: 0`
    // o flex encolhia o botão a 16 px.
    const box = await page.locator('#nav-trigger').boundingBox();
    expect(box?.width).toBeCloseTo(136, 0);
  });
});

test.describe('Nav Menu reopened mid-close (#189)', () => {
  test('a drawer reopened before the close tween ends stays clickable', async ({ page }) => {
    await page.goto('/about');
    const trigger = page.locator('#nav-trigger');
    const drawer = page.locator('.nav-drawer');
    await trigger.click();
    await expect(drawer).toHaveClass(/is-open/);
    // Close and reopen within the 0.3 s close tween (as client navigation closes it on
    // astro:page-load and the visitor reopens right away).
    await page.evaluate(() => {
      const button = document.querySelector('#nav-trigger') as HTMLElement;
      button.click();
      button.click();
    });
    // The 0.4 s open tween was created after the 0.3 s close one: once opacity reaches 1 (on
    // GSAP's own clock), the close tween's onComplete would already have run without the fix.
    await expect.poll(() => drawer.evaluate((el) => getComputedStyle(el).opacity)).toBe('1');
    await expect(trigger).toHaveAttribute('aria-expanded', 'true');
    await expect(drawer).toHaveClass(/is-open/);
    const onTop = await page.evaluate(() => {
      const link = document.querySelector('.nav-drawer__link[href="/contato"]') as HTMLElement;
      const r = link.getBoundingClientRect();
      const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return !!top && (top === link || link.contains(top));
    });
    expect(onTop).toBe(true);
    await page.locator('.nav-drawer__link[href="/contato"]').click({ timeout: 5_000 });
    await expect(page).toHaveURL(/\/contato/);
  });
});

test.describe('Nav Menu visibility per route', () => {
  test('should be hidden on the Home route', async ({ page }) => {
    await page.goto('/');

    await expect(page.locator('.nav-menu-wrapper')).toHaveClass(HIDDEN_WRAPPER);
  });

  test('should be visible on non-Home routes', async ({ page }) => {
    await page.goto('/about');

    await expect(page.locator('.nav-menu-wrapper')).not.toHaveClass(HIDDEN_WRAPPER);
  });

  /**
   * Mesma classe de bug do ReturnButton: componente persistido, estado
   * derivado da rota, precisa resincronizar em toda navegação client-side —
   * inclusive fechando o drawer se ele estiver aberto ao chegar na Home.
   *
   * Monta histórico real (Home → About) e usa o ReturnButton (history.back)
   * para voltar — o item Home do drawer também levaria a `/`, mas o back
   * exercita o caminho que fecha o drawer no `astro:page-load`.
   */
  test('should sync visibility across client-side navigation and close an open drawer', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.locator('.collage__nav')).toBeVisible();

    await page.locator('.collage__nav a[href="/about"]').click();
    await expect(page).toHaveURL(/\/about\/?$/);
    await expect(page.locator('.nav-menu-wrapper')).not.toHaveClass(HIDDEN_WRAPPER);

    await page.locator('#nav-trigger').click();
    await expect(page.locator('#nav-drawer')).toHaveClass(/is-open/);

    await page.locator('#return-button').click();

    await expect(page).toHaveURL(/\/$/);
    await expect(page.locator('.nav-menu-wrapper')).toHaveClass(HIDDEN_WRAPPER);
    await expect(page.locator('#nav-drawer')).not.toHaveClass(/is-open/);
  });
});

/** Os 7 destinos do menu da flor, na ordem do NavDrawer. */
const DRAWER_HREFS = [
  '/',
  '/about',
  '/archive',
  '/colagens',
  '/branding',
  '/trabalhos',
  '/contato',
] as const;

/**
 * #294: no celular a lista era uma linha só e os itens depois de Archive ficavam
 * fora da tela (viewport travada, sem rolagem). #308: o mesmo no celular deitado
 * e no tablet, acima de 768 px. Sempre que a linha não cabe, ela vira coluna, e
 * cada item tem de estar inteiro na tela, ser o elemento no ponto do toque e ter
 * pelo menos 44 px de altura de toque.
 */
const COLUMN_VIEWPORTS = [
  { name: 'celular em retrato (#294)', width: 393, height: 727 },
  { name: 'celular deitado (#308)', width: 844, height: 390 },
  { name: 'Pixel 5 deitado (#308)', width: 851, height: 393 },
  { name: 'iPad em retrato (#308)', width: 810, height: 1080 },
  { name: 'tela de 1024 (#308)', width: 1024, height: 576 },
] as const;

for (const { name, width, height } of COLUMN_VIEWPORTS) {
  test.describe(`Nav drawer em coluna: ${name}, ${width} × ${height}`, () => {
    test.use({ viewport: { width, height }, hasTouch: true });

    test('os 7 itens cabem inteiros na tela, são clicáveis e têm 44 px de toque', async ({
      page,
    }) => {
      await page.goto('/about');
      await page.locator('#nav-trigger').click();
      const drawer = page.locator('#nav-drawer');
      await expect(drawer).toHaveClass(/is-open/);
      await expect.poll(() => drawer.evaluate((el) => getComputedStyle(el).opacity)).toBe('1');

      const items = await page.evaluate((hrefs) => {
        return hrefs.map((href) => {
          const link = document.querySelector(
            `.nav-drawer__link[data-nav-href="${href}"]`
          ) as HTMLElement | null;
          if (!link) {
            return { href, found: false, inside: false, onTop: false, tall: false };
          }
          const r = link.getBoundingClientRect();
          const inside =
            r.width > 0 &&
            r.height > 0 &&
            r.left >= 0 &&
            r.top >= 0 &&
            r.right <= window.innerWidth &&
            r.bottom <= window.innerHeight;
          // O item da rota atual tem `pointer-events: none` de propósito.
          const current = link.getAttribute('aria-current') === 'page';
          const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
          const onTop = current || (!!top && (top === link || link.contains(top)));
          return { href, found: true, inside, onTop, tall: r.height >= 44 };
        });
      }, DRAWER_HREFS);

      for (const item of items) {
        expect(item, `item ${item.href}`).toEqual({
          href: item.href,
          found: true,
          inside: true,
          onTop: true,
          tall: true,
        });
      }

      await page.locator('.nav-drawer__link[data-nav-href="/trabalhos"]').click({ timeout: 5_000 });
      await expect(page).toHaveURL(/\/trabalhos\/?$/);
    });
  });
}

/**
 * #308: logo acima de `$nav-drawer-row-min` (1180 px) a lista volta a ser uma
 * linha, e a linha tem de caber inteira na tela, com os itens clicáveis.
 */
test.describe('Nav drawer em linha logo acima do corte (#308)', () => {
  test.use({ viewport: { width: 1181, height: 720 } });

  test('em 1181 × 720 a linha cabe inteira na tela', async ({ page }) => {
    await page.goto('/about');
    await page.locator('#nav-trigger').click();
    const drawer = page.locator('#nav-drawer');
    await expect(drawer).toHaveClass(/is-open/);
    await expect.poll(() => drawer.evaluate((el) => getComputedStyle(el).opacity)).toBe('1');

    const direction = await page
      .locator('.nav-drawer__list')
      .evaluate((el) => getComputedStyle(el).flexDirection);
    expect(direction).toBe('row');

    const items = await page.evaluate((hrefs) => {
      return hrefs.map((href) => {
        const link = document.querySelector(
          `.nav-drawer__link[data-nav-href="${href}"]`
        ) as HTMLElement;
        const r = link.getBoundingClientRect();
        const current = link.getAttribute('aria-current') === 'page';
        const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        return {
          href,
          inside: r.left >= 0 && r.right <= window.innerWidth,
          onTop: current || (!!top && (top === link || link.contains(top))),
        };
      });
    }, DRAWER_HREFS);
    for (const item of items) {
      expect(item, `item ${item.href}`).toEqual({ href: item.href, inside: true, onTop: true });
    }
  });
});

test.describe('Nav drawer no desktop (#294, #308)', () => {
  test.use({ viewport: { width: 1280, height: 720 } });

  test('a lista continua numa linha só', async ({ page }) => {
    await page.goto('/about');
    await page.locator('#nav-trigger').click();
    await expect(page.locator('#nav-drawer')).toHaveClass(/is-open/);

    const direction = await page
      .locator('.nav-drawer__list')
      .evaluate((el) => getComputedStyle(el).flexDirection);
    expect(direction).toBe('row');
  });
});

/**
 * GSAP do menu sob demanda (#550): o pacote só desce na intenção (ponteiro, foco, toque) ou no
 * clique. Com ele atrasado, o clique e o teclado ainda terminam com o menu aberto e o foco no
 * primeiro link; sem ele (rede), o menu abre e fecha sem a animação.
 */
test.describe('Nav Menu com o GSAP sob demanda (#550)', () => {
  const GSAP_CHUNK = '**/_astro/gsap.*.js';

  /** O foco está no primeiro item focável do drawer (o mesmo seletor do NavMenu). */
  const focusOnFirstItem = (page: import('@playwright/test').Page) =>
    page.evaluate(() => {
      const first = document
        .getElementById('nav-drawer')
        ?.querySelector('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])');
      return first !== null && first !== undefined && document.activeElement === first;
    });

  const drawerOpacity = (page: import('@playwright/test').Page) =>
    page.locator('#nav-drawer').evaluate((el) => getComputedStyle(el).opacity);

  for (const via of ['clique', 'Tab e Enter'] as const) {
    test(`com o GSAP atrasado, ${via} abre o menu inteiro`, async ({ page, browserName }) => {
      test.skip(via === 'Tab e Enter' && browserName === 'webkit', 'Tab do WebKit não foca botões');
      await page.route(GSAP_CHUNK, async (route) => {
        // Atraso no servidor falso, não no teste: o menu é acionado antes de o GSAP chegar.
        await new Promise((resolve) => setTimeout(resolve, 500));
        await route.continue();
      });
      await page.goto('/about');
      const trigger = page.locator('#nav-trigger');
      await expect(trigger).toBeVisible();

      if (via === 'clique') {
        await trigger.click();
      } else {
        for (let i = 0; i < 10; i += 1) {
          await page.keyboard.press('Tab');
          if (await trigger.evaluate((el) => el === document.activeElement)) {
            break;
          }
        }
        await expect(trigger).toBeFocused();
        await page.keyboard.press('Enter');
      }

      await expect(trigger).toHaveAttribute('aria-expanded', 'true');
      await expect.poll(() => drawerOpacity(page)).toBe('1');
      await expect.poll(() => focusOnFirstItem(page)).toBe(true);
    });
  }

  test('sem o GSAP (rede), o menu abre e fecha sem a animação', async ({ page }) => {
    await page.route(GSAP_CHUNK, (route) => route.abort());
    await page.goto('/about');
    const trigger = page.locator('#nav-trigger');
    const drawer = page.locator('#nav-drawer');

    await trigger.click();
    await expect(trigger).toHaveAttribute('aria-expanded', 'true');
    await expect.poll(() => drawerOpacity(page)).toBe('1');
    await expect.poll(() => focusOnFirstItem(page)).toBe(true);

    await page.keyboard.press('Escape');
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await expect.poll(() => drawerOpacity(page)).toBe('0');
    await expect(drawer).not.toHaveClass(/is-open/);
  });
});

/**
 * Menu com a página nova trocada e os scripts dela ainda carregando (#704). A Gabi viu, no Safari,
 * o Archive aberto com "About me" marcado no menu. O `body` novo (com `data-nav-current`) entra no
 * swap, mas o `astro:page-load` só sai depois de o Astro carregar e rodar os scripts da página nova
 * (no WebKit do Playwright no Linux, a transição até o swap levou cerca de 150–300 ms, contra 20–60 ms
 * no Chromium; o Safari real não foi medido). O teste segura os módulos JS novos (os
 * já carregados não voltam à rede) para o `astro:page-load` não sair: o menu tem de acompanhar a
 * rota já no swap, com a flor fechada e o item da página nova marcado.
 */
test.describe('Nav Menu sincroniza no swap, antes do page-load (#704)', () => {
  test('com os scripts da página nova atrasados, o item marcado já é o da rota nova', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      const w = window as unknown as { __pageLoads: number };
      w.__pageLoads = 0;
      document.addEventListener('astro:page-load', () => {
        w.__pageLoads += 1;
      });
    });
    await page.goto('/about');
    const trigger = page.locator('#nav-trigger');
    await trigger.click();
    const drawer = page.locator('#nav-drawer');
    await expect(drawer).toHaveClass(/is-open/);
    await expect.poll(() => drawer.evaluate((el) => getComputedStyle(el).opacity)).toBe('1');
    const loadsBefore = await page.evaluate(
      () => (window as unknown as { __pageLoads: number }).__pageLoads
    );

    // Daqui em diante, todo módulo JS novo fica pendurado até o fim do teste.
    await page.route('**/_astro/**/*.js', () => undefined);

    await page.locator('.nav-drawer__link[href="/archive"]').click();
    await expect(page.locator('body')).toHaveAttribute('data-nav-current', '/archive');

    await expect(page.locator('#nav-drawer [aria-current="page"]')).toHaveAttribute(
      'data-nav-href',
      '/archive'
    );
    await expect(page.locator('#nav-drawer [data-nav-href="/about"]')).not.toHaveAttribute(
      'aria-current',
      'page'
    );
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    // O cenário vale: o `astro:page-load` da rota nova ainda não saiu.
    expect(
      await page.evaluate(() => (window as unknown as { __pageLoads: number }).__pageLoads)
    ).toBe(loadsBefore);

    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });
});
